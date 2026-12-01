// Чернетки карток клієнтів (ADR 0004, міграція 20261201120000_client_drafts.sql): чернетка з тексту звернення
// зберігається автоматично й видна в списку клієнтів з позначкою «Draft», доки людина не створить з неї картку
// («Create client card» — ті самі перевірки, що й без чернетки) або не відкине її. Текст звернення не зберігається —
// лише поля чернетки. Тут — чисті перетворення без мережі й бази; запис і читання — у src/app/clients/.
import type { CardForm } from "./card";
import { draftToCardForm, type IntakeDraft } from "./intake";
import type { IntakeDraftResponse } from "./intake-draft";

/** Позначка чернетки в списку клієнтів: слово й маркер (DESIGN.md: статус ніколи не лише кольором). */
export const DRAFT_BADGE = "Draft";
/** Під повідомленням чернетки (AC-INTAKE-01, 02, 04, 05): куди вона збереглася. */
export const DRAFT_SAVED = "Saved to Clients as a draft until you create the card or discard it.";
/** Чернетка без імені в списку клієнтів. */
export const UNTITLED_DRAFT = "Untitled draft";
/** Пояснення над списком, коли чернетки є. */
export const DRAFTS_NOTE =
  "Drafts are saved automatically from client requests. They are not client cards yet: open one to check the fields and create the card.";
export const DRAFT_DISCARDED = "Draft discarded.";
/** Над формою, відкритою з автозбереженої чернетки. */
export const CONTINUING_DRAFT = "You're continuing a saved draft.";
export const CONTINUING_DRAFT_HINT = "Check the fields and create the card. Until then it stays in Clients as a draft.";

export const CLIENT_DRAFT_COLUMNS =
  "id, client_type, name, date_of_birth, session_language, email, guardian_name, guardian_email, created_at" as const;

export interface ClientDraftRow {
  id: string;
  client_type: string | null;
  name: string | null;
  date_of_birth: string | null;
  session_language: string | null;
  email: string | null;
  guardian_name: string | null;
  guardian_email: string | null;
  created_at: string;
}

/** Рядок для insert у public.client_drafts — лише колонки з колонкового GRANT. */
export type ClientDraftInsert = Omit<ClientDraftRow, "id" | "created_at">;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** id чернетки з форми чи адреси: лише UUID, інакше null (у запит до бази довільний рядок не йде). */
export function draftIdOrNull(value: unknown): string | null {
  return typeof value === "string" && UUID.test(value) ? value : null;
}

/** Чернетка форми (значення PM «Adult» / «Child») → рядок client_drafts (adult / child, як у clients). */
export function draftToRow(draft: IntakeDraft): ClientDraftInsert {
  const form = draftToCardForm(draft);
  return {
    client_type: form.type || null,
    name: draft.name,
    date_of_birth: draft.dateOfBirth,
    session_language: draft.sessionLanguage,
    email: draft.email,
    guardian_name: draft.guardianName,
    guardian_email: draft.guardianEmail,
  };
}

/** Рядок чернетки → значення форми картки (порожнє поле — ""). */
export function rowToCardForm(row: ClientDraftRow): CardForm {
  return {
    type: row.client_type === "adult" || row.client_type === "child" ? row.client_type : "",
    name: row.name ?? "",
    dateOfBirth: row.date_of_birth ?? "",
    language: row.session_language ?? "",
    email: row.email ?? "",
    guardianName: row.guardian_name ?? "",
    guardianEmail: row.guardian_email ?? "",
  };
}

/** Куди записати чернетку: клієнт Supabase користувача (RLS client_drafts_insert_staff) або підміна в тестах. */
export interface DraftStore {
  from(table: "client_drafts"): {
    insert(row: ClientDraftInsert): { select(columns: "id"): { single(): PromiseLike<{ data: { id: string } | null }> } };
    delete(): { eq(column: "id", value: string): PromiseLike<unknown> };
  };
}

/**
 * Готову чернетку (status ok або needs_info) записує в client_drafts і повертає з draftId (ADR 0004). Відмова,
 * недоступність чи заборона нічого не пишуть. Збій запису чернетку у формі не скасовує: draftId — null.
 * `replaceDraftId` — чернетка, якою форма була заповнена досі: нова її замінює (у списку не лишається дубля), але
 * лише після того, як нову збережено, — інакше людина втратила б і стару.
 */
export async function saveIntakeDraft(
  response: IntakeDraftResponse,
  store: DraftStore,
  replaceDraftId: string | null = null,
): Promise<IntakeDraftResponse> {
  if (response.kind !== "draft") return response;
  const { data } = await store.from("client_drafts").insert(draftToRow(response.draft)).select("id").single();
  const draftId = data?.id ?? null;
  if (draftId && replaceDraftId && replaceDraftId !== draftId) {
    await store.from("client_drafts").delete().eq("id", replaceDraftId);
  }
  return { ...response, draftId };
}

/** Назва чернетки в списку: ім'я клієнта або «Untitled draft». */
export function draftTitle(row: Pick<ClientDraftRow, "name">): string {
  return row.name?.trim() || UNTITLED_DRAFT;
}
