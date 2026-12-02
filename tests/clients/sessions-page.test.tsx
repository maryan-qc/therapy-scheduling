// Прийоми клієнта на сторінці картки /clients/[id]: серверна сторінка рендериться в HTML з підміненими сесією
// (requireViewer) і клієнтом Supabase, який віддає задані рядки й записує запити. Так тест бачить і розмітку, і те,
// що сторінка просить утримання саме цього клієнта. Хто які рядки отримує — RLS, tests/db/client-sessions.test.ts.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NO_PAST_SESSIONS, NO_UPCOMING_SESSIONS, OWN_SESSIONS_ONLY } from "@/app/clients/[id]/client-sessions";
import { at } from "../holds/fixtures";

const CLIENT_ID = "6f1c2a4e-1b0d-4c2e-9a51-6a7b0c3d2e10";

const mocks = vi.hoisted(() => ({
  role: "scheduler" as string | null,
  rows: {} as Record<string, unknown[]>,
  single: null as unknown,
  calls: [] as string[],
}));

/** Клієнт Supabase: ланцюжок запиту до таблиці віддає mocks.rows[таблиця], maybeSingle — mocks.single; записує виклики. */
function stubSupabase() {
  return {
    from: (table: string) => {
      const builder: Record<string, unknown> = new Proxy(
        {},
        {
          get(_target, prop: string) {
            if (prop === "then")
              return (resolve: (value: unknown) => unknown) =>
                Promise.resolve({ data: mocks.rows[table] ?? [], error: null }).then(resolve);
            if (prop === "maybeSingle") return () => Promise.resolve({ data: mocks.single, error: null });
            return (...args: unknown[]) => {
              mocks.calls.push(`${table}.${prop}(${args.map((arg) => JSON.stringify(arg)).join(", ")})`);
              return builder;
            };
          },
        },
      );
      return builder;
    },
  };
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/viewer", () => ({
  requireViewer: async () => ({ role: mocks.role, email: "user@example.test", supabase: stubSupabase() }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), useRouter: () => ({ refresh: vi.fn() }) }));

const { default: ClientCardPage } = await import("@/app/clients/[id]/page");

const cardPage = async (query: Record<string, string> = {}) =>
  renderToStaticMarkup(
    await ClientCardPage({ params: Promise.resolve({ id: CLIENT_ID }), searchParams: Promise.resolve(query) } as never),
  );

const CLIENT = {
  id: CLIENT_ID,
  name: "Lena Hart",
  client_type: "adult",
  date_of_birth: "1990-03-15",
  session_language: "English",
  email: "lena.hart@example.test",
  guardian_name: null,
  guardian_email: null,
  insurance_status: "verified",
};

/** Рядок утримання так, як його повертає select з вкладеним slots!inner(…). */
function holdRow(id: string, therapistId: string, date: string, time: string, confirmed: boolean) {
  return {
    id,
    slot_id: `slot-${id}`,
    client_id: CLIENT_ID,
    created_at: "2026-11-01T10:00:00.000Z",
    expires_at: "2026-11-02T10:00:00.000Z",
    confirmed_at: confirmed ? "2026-11-01T11:00:00.000Z" : null,
    released_at: null,
    slots: {
      id: `slot-${id}`,
      therapist_id: therapistId,
      starts_at: at(date, time),
      ends_at: new Date(new Date(at(date, time)).getTime() + 60 * 60_000).toISOString(),
    },
  };
}

/** Ще активне утримання (створене годину тому, діє ще 23 години) на майбутній слот — у Upcoming воно «Held». */
function heldRow(id: string, date: string, time: string) {
  const now = Date.now();
  return {
    ...holdRow(id, "therapist-1", date, time, false),
    created_at: new Date(now - 60 * 60_000).toISOString(),
    expires_at: new Date(now + 23 * 60 * 60_000).toISOString(),
  };
}

beforeEach(() => {
  mocks.role = "scheduler";
  mocks.single = CLIENT;
  mocks.calls = [];
  mocks.rows = {
    holds: [
      holdRow("h1", "therapist-1", "2026-11-10", "09:00", true),
      holdRow("h2", "therapist-2", "2099-01-05", "10:00", true),
    ],
    therapists: [
      { id: "therapist-1", name: "Therapist One" },
      { id: "therapist-2", name: "Therapist Two" },
    ],
  };
});

describe("прийоми клієнта на сторінці картки", () => {
  it("планувальник бачить наступні й минулі прийоми з датою, часом, тривалістю й терапевтом", async () => {
    const page = await cardPage();

    expect(page).toContain("Sessions");
    expect(page).toContain("Time zone: America/Los_Angeles");
    expect(page.match(/data-testid="session-row"/g)).toHaveLength(2);
    expect(page).toContain("2026-11-10");
    expect(page).toContain("09:00–10:00");
    expect(page).toContain("2099-01-05");
    expect(page).toContain("60 min");
    expect(page).toContain("Therapist One");
    expect(page).toContain("Therapist Two");
    expect(page).not.toContain(OWN_SESSIONS_ONLY);
  });

  it("сторінка просить утримання саме цього клієнта, без звільнених", async () => {
    await cardPage();

    expect(mocks.calls).toContain(`holds.eq("client_id", "${CLIENT_ID}")`);
    expect(mocks.calls).toContain(`holds.is("released_at", null)`);
  });

  it("терапевт бачить підпис, що в списку лише його прийоми з клієнтом", async () => {
    mocks.role = "therapist";
    mocks.rows.holds = [holdRow("h1", "therapist-1", "2026-11-10", "09:00", true)];
    mocks.rows.therapists = [{ id: "therapist-1", name: "Therapist One" }];

    const page = await cardPage();

    expect(page).toContain(OWN_SESSIONS_ONLY);
    expect(page).toContain("Therapist One");
    expect(page).not.toContain("Therapist Two");
  });

  it("без прийомів — порожні стани обох списків", async () => {
    mocks.rows.holds = [];

    const page = await cardPage();

    expect(page).toContain(NO_UPCOMING_SESSIONS);
    expect(page).toContain(NO_PAST_SESSIONS);
    expect(page).not.toContain('data-testid="session-row"');
  });

  it("картки немає або доступу немає — прийомів не показуємо й не читаємо", async () => {
    mocks.single = null;

    const page = await cardPage();

    expect(page).not.toContain("Sessions");
    expect(mocks.calls.some((call) => call.startsWith("holds."))).toBe(false);
  });
});

describe("підтвердження утримання з картки клієнта", () => {
  beforeEach(() => {
    mocks.rows.holds = [heldRow("h-held", "2099-01-06", "09:00"), holdRow("h2", "therapist-2", "2099-01-05", "10:00", true)];
  });

  it("AC-HOLD-12: планувальник підтверджує з картки — «Confirm» лише в рядку «Held», з id утримання й поверненням на картку", async () => {
    const page = await cardPage();

    expect(page).toContain(">Action<");
    expect(page.match(/name="hold_id"/g)).toHaveLength(1);
    expect(page).toContain('name="hold_id" value="h-held"');
    expect(page).toContain(`name="back" value="/clients/${CLIENT_ID}"`);
    expect(page).toContain("Confirm");
  });

  it("AC-HOLD-19: адміністратор теж підтверджує з картки, так само як планувальник", async () => {
    mocks.role = "admin";

    expect(await cardPage()).toContain('name="hold_id" value="h-held"');
  });

  it("AC-HOLD-14: терапевт кнопки «Confirm» у картці не бачить — підтверджують лише планувальник і адміністратор", async () => {
    mocks.role = "therapist";
    mocks.rows.therapists = [{ id: "therapist-1", name: "Therapist One" }];

    const page = await cardPage();

    expect(page).toContain("Held");
    expect(page).not.toContain('name="hold_id"');
    expect(page).not.toContain(">Action<");
  });

  it("AC-HOLD-12: після підтвердження з картки вона показує «Hold confirmed.»", async () => {
    const page = await cardPage({ ok: "confirm.OK" });

    expect(page).toContain("Hold confirmed.");
    expect(page).not.toContain('role="alert"');
  });

  it("AC-HOLD-13: прострочене утримання не підтверджується — картка показує «This hold has expired. Hold the slot again.»", async () => {
    const refused = await cardPage({ error: "confirm.HOLD_EXPIRED" });

    expect(refused).toContain("This hold has expired. Hold the slot again.");
    expect(refused).not.toContain("Hold confirmed.");
  });

  it("невідомий код у ?error= не показує жодного повідомлення", async () => {
    const page = await cardPage({ error: "confirm.SOMETHING_ELSE" });

    expect(page).not.toContain('role="alert"');
  });
});
