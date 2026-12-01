// Автозбережені чернетки карток (ADR 0004): дія requestIntakeDraft зберігає готову чернетку в client_drafts, список
// клієнтів показує її над картками з позначкою «Draft», форма нової картки продовжує її (?draft=<id>), а «Create client
// card» після створення картки прибирає чернетку. Картку, як і раніше, створює лише людина (AC-INTAKE-03); терапевт
// чернеток не бачить (AC-INTAKE-09). Сесію, Supabase, модель і навігацію Next підмінено; RLS — у
// tests/db/client-drafts.test.ts.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CardForm } from "@/lib/clients/card";
import {
  CONTINUING_DRAFT,
  DRAFT_BADGE,
  DRAFT_DISCARDED,
  DRAFT_SAVED,
  DRAFTS_NOTE,
  UNTITLED_DRAFT,
  draftIdOrNull,
  draftTitle,
  draftToRow,
  rowToCardForm,
  saveIntakeDraft,
  type ClientDraftRow,
  type DraftStore,
} from "@/lib/clients/drafts";
import { DRAFT_READY, type IntakeDraft } from "@/lib/clients/intake";

const DRAFT_ID = "11111111-2222-4333-8444-555555555555";

const mocks = vi.hoisted(() => ({
  role: "scheduler" as string | null,
  tables: {} as Record<string, unknown[]>,
  calls: [] as string[],
  inserted: [] as { table: string; row: unknown }[],
  deleted: [] as { table: string; id: unknown }[],
  insertError: false,
  redirect: vi.fn(),
}));

/** Supabase-заглушка: select повертає mocks.tables[table]; insert / delete записує, що й куди. */
function fakeSupabase() {
  const query = (table: string) => {
    const rows = () => mocks.tables[table] ?? [];
    const builder: Record<string, unknown> = {
      select: () => builder,
      order: () => builder,
      range: () => builder,
      eq: (_column: string, id: unknown) => {
        if (pendingDelete) {
          mocks.deleted.push({ table, id });
          return Promise.resolve({ data: null, error: null });
        }
        filterId = id;
        return builder;
      },
      maybeSingle: () => Promise.resolve({ data: rows().find((r) => (r as { id: string }).id === filterId) ?? null, error: null }),
      single: () =>
        Promise.resolve(
          mocks.insertError
            ? { data: null, error: { code: "42501", message: "denied" } }
            : { data: { id: table === "clients" ? "card-10" : DRAFT_ID }, error: null },
        ),
      insert: (row: unknown) => {
        mocks.inserted.push({ table, row });
        return builder;
      },
      delete: () => {
        pendingDelete = true;
        return builder;
      },
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(resolve),
    };
    let pendingDelete = false;
    let filterId: unknown;
    return builder;
  };
  return {
    from: (table: string) => {
      mocks.calls.push(table);
      return query(table);
    },
  };
}

/** Та сама заглушка як сховище чернеток для saveIntakeDraft. */
const draftStore = () => fakeSupabase() as unknown as DraftStore;

vi.mock("@/lib/supabase/viewer", () => ({
  requireViewer: async () => ({ role: mocks.role, email: "user@example.test", supabase: fakeSupabase() }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));

const { default: ClientsPage } = await import("@/app/clients/page");
const { default: NewClientCardPage } = await import("@/app/clients/new/page");
const { createClientCard, discardClientDraft } = await import("@/app/clients/actions");
const { IntakeNotice, draftNotice } = await import("@/app/clients/new/intake-draft-panel");

const clientTenDraft: IntakeDraft = {
  status: "ok",
  clientType: "Adult",
  name: "Client Ten",
  dateOfBirth: "1990-05-14",
  sessionLanguage: "English",
  email: "client10@example.test",
  guardianName: null,
  guardianEmail: null,
  message: DRAFT_READY,
};
const clientTenRow: ClientDraftRow = {
  id: DRAFT_ID,
  client_type: "adult",
  name: "Client Ten",
  date_of_birth: "1990-05-14",
  session_language: "English",
  email: "client10@example.test",
  guardian_name: null,
  guardian_email: null,
  created_at: "2026-12-01T10:00:00Z",
};

function formData(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

beforeEach(() => {
  mocks.role = "scheduler";
  mocks.tables = {};
  mocks.calls = [];
  mocks.inserted = [];
  mocks.deleted = [];
  mocks.insertError = false;
  mocks.redirect.mockReset();
});

describe("перетворення чернетки (src/lib/clients/drafts.ts)", () => {
  it("AC-INTAKE-03: чернетка форми ↔ рядок client_drafts без втрат; порожнє — null у базі й \"\" у формі", () => {
    const row = draftToRow(clientTenDraft);
    expect(row).toEqual({
      client_type: "adult",
      name: "Client Ten",
      date_of_birth: "1990-05-14",
      session_language: "English",
      email: "client10@example.test",
      guardian_name: null,
      guardian_email: null,
    });
    const form: CardForm = rowToCardForm({ ...clientTenRow, ...row });
    expect(form).toEqual({
      type: "adult",
      name: "Client Ten",
      dateOfBirth: "1990-05-14",
      language: "English",
      email: "client10@example.test",
      guardianName: "",
      guardianEmail: "",
    });
    expect(draftToRow({ ...clientTenDraft, clientType: null, name: null }).client_type).toBeNull();
    expect(rowToCardForm({ ...clientTenRow, client_type: "teen" }).type).toBe("");
  });

  it("AC-INTAKE-03: id чернетки — лише UUID; без імені чернетка — «Untitled draft»", () => {
    expect(draftIdOrNull(DRAFT_ID)).toBe(DRAFT_ID);
    expect(draftIdOrNull("1 or 1=1")).toBeNull();
    expect(draftIdOrNull(undefined)).toBeNull();
    expect(draftTitle({ name: "  " })).toBe(UNTITLED_DRAFT);
    expect(draftTitle({ name: "Client Ten" })).toBe("Client Ten");
  });
});

describe("запис чернетки (saveIntakeDraft — його викликає дія requestIntakeDraft)", () => {
  it("AC-INTAKE-03: готова чернетка записується в client_drafts (не в clients) і повертається з draftId", async () => {
    const response = await saveIntakeDraft({ kind: "draft", draft: clientTenDraft }, draftStore());

    expect(response).toEqual({ kind: "draft", draft: clientTenDraft, draftId: DRAFT_ID });
    expect(mocks.inserted).toEqual([{ table: "client_drafts", row: draftToRow(clientTenDraft) }]);
    expect(mocks.calls).not.toContain("clients");
  });

  it("AC-INTAKE-03: збій запису чернетки не ламає форму — чернетка повертається з draftId null", async () => {
    mocks.insertError = true;

    const response = await saveIntakeDraft({ kind: "draft", draft: clientTenDraft }, draftStore());

    expect(response).toEqual({ kind: "draft", draft: clientTenDraft, draftId: null });
  });

  it("AC-INTAKE-03: нова чернетка в тій самій формі замінює попередню — у списку не лишається дубля", async () => {
    const OLD = "33333333-2222-4333-8444-555555555555";

    const response = await saveIntakeDraft({ kind: "draft", draft: clientTenDraft }, draftStore(), OLD);

    expect(response).toEqual({ kind: "draft", draft: clientTenDraft, draftId: DRAFT_ID });
    expect(mocks.deleted).toEqual([{ table: "client_drafts", id: OLD }]);
  });

  it("AC-INTAKE-03: нову чернетку не збережено — попередня лишається (людина не втрачає обох)", async () => {
    mocks.insertError = true;

    await saveIntakeDraft({ kind: "draft", draft: clientTenDraft }, draftStore(), "33333333-2222-4333-8444-555555555555");

    expect(mocks.deleted).toEqual([]);
  });

  it("AC-INTAKE-09: відмова, недоступність чи заборона — нічого не зберігається", async () => {
    for (const kind of ["refused", "unavailable", "forbidden"] as const) {
      expect(await saveIntakeDraft({ kind, message: "…" }, draftStore())).toEqual({ kind, message: "…" });
    }
    expect(mocks.inserted).toEqual([]);
    expect(mocks.calls).toEqual([]);
  });
});

describe("створення картки з чернетки й відкидання чернетки", () => {
  const clientTenForm = {
    type: "adult",
    name: "Client Ten",
    email: "client10@example.test",
    date_of_birth: "1990-05-14",
    session_language: "English",
  };

  it("AC-INTAKE-03: «Create client card» з draft_id створює картку й прибирає саме цю чернетку", async () => {
    await createClientCard({ errors: [], values: {} as CardForm }, formData({ ...clientTenForm, draft_id: DRAFT_ID }));

    expect(mocks.inserted.map((i) => i.table)).toEqual(["clients"]);
    expect(mocks.deleted).toEqual([{ table: "client_drafts", id: DRAFT_ID }]);
    expect(mocks.redirect).toHaveBeenCalledWith("/clients/card-10?ok=created");
  });

  it("AC-INTAKE-03: картку не створено (помилка форми) — чернетка лишається; довільний draft_id у базу не йде", async () => {
    await createClientCard(
      { errors: [], values: {} as CardForm },
      formData({ ...clientTenForm, date_of_birth: "", draft_id: DRAFT_ID }),
    );
    await createClientCard({ errors: [], values: {} as CardForm }, formData({ ...clientTenForm, draft_id: "x' or 1=1" }));

    expect(mocks.deleted).toEqual([]);
  });

  it("AC-INTAKE-03: «Discard» прибирає чернетку й повертає до списку з «Draft discarded.»", async () => {
    await discardClientDraft(formData({ draft_id: DRAFT_ID }));

    expect(mocks.deleted).toEqual([{ table: "client_drafts", id: DRAFT_ID }]);
    expect(mocks.redirect).toHaveBeenCalledWith("/clients?ok=draft-discarded");
  });
});

describe("сторінки: список із чернетками й продовження чернетки", () => {
  it("AC-INTAKE-03: планувальник бачить чернетку над картками з позначкою «Draft», «Continue» і «Discard»", async () => {
    mocks.tables.client_drafts = [clientTenRow, { ...clientTenRow, id: "22222222-2222-4333-8444-555555555555", name: null }];
    mocks.tables.clients = [];

    const html = renderToStaticMarkup(await ClientsPage({ searchParams: Promise.resolve({}) } as never));

    expect(html).toContain(DRAFTS_NOTE);
    expect(html.match(/data-testid="client-draft-row"/g)).toHaveLength(2);
    expect(html.match(/data-testid="draft-badge"/g)).toHaveLength(2);
    expect(html).toContain(`>${DRAFT_BADGE}</span>`);
    expect(html).toContain(`href="/clients/new?draft=${DRAFT_ID}"`);
    expect(html).toContain(UNTITLED_DRAFT);
    expect(html).toContain("Discard");
    // Чернетка — не картка: посилання на сторінку картки /clients/<id> для неї немає.
    expect(html).not.toContain(`href="/clients/${DRAFT_ID}"`);
    expect(html).not.toContain("No clients yet.");
  });

  it("AC-INTAKE-03: після «Discard» список показує «Draft discarded.»", async () => {
    const html = renderToStaticMarkup(
      await ClientsPage({ searchParams: Promise.resolve({ ok: "draft-discarded" }) } as never),
    );
    expect(html).toContain(DRAFT_DISCARDED);
  });

  it("AC-INTAKE-09: терапевт чернеток не бачить — сторінка їх навіть не запитує", async () => {
    mocks.role = "therapist";
    mocks.tables.client_drafts = [clientTenRow];

    const html = renderToStaticMarkup(await ClientsPage());

    expect(mocks.calls).not.toContain("client_drafts");
    expect(html).not.toContain(DRAFT_BADGE);
    expect(html).not.toContain("Client Ten");
  });

  it("AC-INTAKE-03: ?draft=<id> відкриває форму з полями чернетки й draft_id; без збереження картки не створено", async () => {
    mocks.tables.client_drafts = [clientTenRow];

    const html = renderToStaticMarkup(await NewClientCardPage({ searchParams: Promise.resolve({ draft: DRAFT_ID }) } as never));

    expect(html).toContain(CONTINUING_DRAFT.replaceAll("'", "&#x27;"));
    expect(html).toContain(`name="draft_id" value="${DRAFT_ID}"`);
    expect(html).toContain('value="Client Ten"');
    expect(html).toContain('value="client10@example.test"');
    expect(mocks.inserted).toEqual([]);
  });

  it("AC-INTAKE-09: терапевт за ?draft=<id> бачить відмову, чернетку не читає", async () => {
    mocks.role = "therapist";
    mocks.tables.client_drafts = [clientTenRow];

    const html = renderToStaticMarkup(await NewClientCardPage({ searchParams: Promise.resolve({ draft: DRAFT_ID }) } as never));

    expect(html).toContain("Only schedulers and admins can create client cards.");
    expect(mocks.calls).not.toContain("client_drafts");
    expect(html).not.toContain("Client Ten");
  });

  it("AC-INTAKE-03: після чернетки під «Draft ready.» — «Saved to Clients as a draft…»; не збережено — без цього рядка", () => {
    const saved = draftNotice({ kind: "draft", draft: clientTenDraft, draftId: DRAFT_ID });
    const notSaved = draftNotice({ kind: "draft", draft: clientTenDraft, draftId: null });

    expect(saved).toEqual({ tone: "ok", message: DRAFT_READY, saved: true });
    expect(renderToStaticMarkup(<IntakeNotice notice={saved} />)).toContain(DRAFT_SAVED);
    expect(renderToStaticMarkup(<IntakeNotice notice={notSaved} />)).not.toContain(DRAFT_SAVED);
    expect(draftNotice({ kind: "unavailable", message: "The assistant is unavailable right now." })).toEqual({
      tone: "attention",
      message: "The assistant is unavailable right now.",
    });
  });
});
