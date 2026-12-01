"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cardErrorCode, cardRoleError, validateClientCard, type CardErrorCode, type CardForm } from "@/lib/clients/card";
import { draftIdOrNull, saveIntakeDraft } from "@/lib/clients/drafts";
import { insuranceResult } from "@/lib/clients/insurance";
import { PRODUCT_MODELS } from "@/lib/ai/models";
import { draftIntake, type IntakeDraftResponse } from "@/lib/clients/intake-draft";
import { practiceDate } from "@/lib/holds/time";
import { requireViewer } from "@/lib/supabase/viewer";

export interface CardFormState {
  errors: CardErrorCode[];
  values: CardForm;
}

function readCardForm(formData: FormData): CardForm {
  const field = (name: string) => String(formData.get(name) ?? "");
  return {
    type: field("type"),
    name: field("name"),
    dateOfBirth: field("date_of_birth"),
    language: field("session_language"),
    email: field("email"),
    guardianName: field("guardian_name"),
    guardianEmail: field("guardian_email"),
  };
}

// Картка клієнта з анкети (AC-CARD-01, 02, 03, 06): вхід і роль перевіряє дія, а не сторінка — Server Action можна
// викликати напряму. Запис — клієнтом користувача, тож діють RLS (clients_insert_staff) і колонковий GRANT.
export async function createClientCard(_previous: CardFormState, formData: FormData): Promise<CardFormState> {
  const values = readCardForm(formData);
  const viewer = await requireViewer();
  const roleError = cardRoleError(viewer.role);
  if (roleError) return { errors: [roleError], values };

  const input = validateClientCard(values, practiceDate(new Date()));
  if (!input.ok) return { errors: input.errors, values };

  const { data, error } = await viewer.supabase.from("clients").insert(input.row).select("id").single();
  if (error || !data) return { errors: [cardErrorCode(error?.code, error?.message)], values };

  // Картку створено з автозбереженої чернетки (ADR 0004) — чернетка своє відслужила: прибираємо її зі списку. Збій
  // видалення картку не скасовує: чернетка лишиться в списку з позначкою «Draft», її можна відкинути вручну.
  const draftId = draftIdOrNull(formData.get("draft_id"));
  if (draftId) await viewer.supabase.from("client_drafts").delete().eq("id", draftId);

  revalidatePath("/clients");
  revalidatePath("/slots");
  redirect(`/clients/${data.id}?ok=created`);
}

// Чернетка картки з тексту звернення (AC-INTAKE-01…09): вхід і роль — requireViewer (getClaims + profiles) ДО
// звернення до моделі; роль перевіряє draftIntake. Картку створює лише createClientCard, коли людина натисне «Create
// client card» (AC-INTAKE-03). Готову чернетку дія зберігає в client_drafts (ADR 0004): вона з'являється в списку
// клієнтів з позначкою «Draft». Текст звернення не зберігається — лише поля чернетки.
export async function requestIntakeDraft(text: string, replaceDraftId?: string | null): Promise<IntakeDraftResponse> {
  const viewer = await requireViewer();
  // Обгортку з ключем (server-only) вантажимо лише тут: модуль дій імпортують і тести інших дій, а поза сервером
  // маркер server-only має кидати помилку (tests/ai-key.test.ts).
  const { productModel } = await import("@/lib/ai/openrouter");
  const response = await draftIntake({
    role: viewer.role,
    text: typeof text === "string" ? text : "",
    model: productModel(),
    today: practiceDate(new Date()),
    // WS11 B: один рядок llm.call на виклик моделі — без тексту звернення (src/lib/ai/llm-log.ts).
    options: { log: { requestId: crypto.randomUUID(), route: "/clients/new", primaryModel: PRODUCT_MODELS[0] } },
  });
  // Запис від імені користувача: RLS client_drafts_insert_staff і колонковий grant (міграція 20261201120000).
  // Попередню чернетку цієї ж форми нова замінює (RLS client_drafts_delete_staff; довільний рядок у базу не йде).
  const saved = await saveIntakeDraft(response, viewer.supabase, draftIdOrNull(replaceDraftId));
  if (saved.kind === "draft" && saved.draftId) revalidatePath("/clients");
  return saved;
}

// Відкинути чернетку зі списку клієнтів (ADR 0004). Хто може — перевіряє RLS client_drafts_delete_staff: прямий
// виклик дії терапевтом нічого не видаляє.
export async function discardClientDraft(formData: FormData): Promise<void> {
  const draftId = draftIdOrNull(formData.get("draft_id"));
  if (!draftId) redirect("/clients");
  const viewer = await requireViewer();
  await viewer.supabase.from("client_drafts").delete().eq("id", draftId);
  revalidatePath("/clients");
  redirect("/clients?ok=draft-discarded");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Статус перевірки страхування (AC-INS-02, 03, 05): хто може позначати й які значення, перевіряє функція бази
// set_insurance_status, тож прямий виклик дії терапевтом нічого не змінює.
export async function setInsuranceStatus(formData: FormData): Promise<void> {
  const clientId = String(formData.get("client_id") ?? "");
  if (!UUID.test(clientId)) redirect("/clients");
  const viewer = await requireViewer();
  const { data, error } = await viewer.supabase.rpc("set_insurance_status", {
    p_client_id: clientId,
    p_status: String(formData.get("insurance_status") ?? ""),
  });
  const code = error ? "SAVE_FAILED" : insuranceResult((data as { code?: unknown } | null)?.code);
  revalidatePath(`/clients/${clientId}`);
  redirect(code === "OK" ? `/clients/${clientId}?ok=insurance` : `/clients/${clientId}?error=${code}`);
}
