import { FilePenLineIcon } from "lucide-react";
import { ActionAlerts } from "@/app/_components/action-alerts";
import { Nav } from "@/app/_components/nav";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { CARD_MESSAGES, cardRoleError } from "@/lib/clients/card";
import {
  CLIENT_DRAFT_COLUMNS,
  CONTINUING_DRAFT,
  CONTINUING_DRAFT_HINT,
  draftIdOrNull,
  rowToCardForm,
  type ClientDraftRow,
} from "@/lib/clients/drafts";
import { practiceDate } from "@/lib/holds/time";
import { requireViewer } from "@/lib/supabase/viewer";
import { requestIntakeDraft } from "../actions";
import { ClientCardForm } from "./card-form";

/** Автозбережена чернетка за id з адреси (RLS client_drafts_select_staff); немає чи не видно — null. */
async function loadDraft(
  supabase: Awaited<ReturnType<typeof requireViewer>>["supabase"],
  id: string | null,
): Promise<ClientDraftRow | null> {
  if (!id) return null;
  const { data } = await supabase
    .from("client_drafts")
    .select(CLIENT_DRAFT_COLUMNS)
    .eq("id", id)
    .maybeSingle<ClientDraftRow>();
  return data;
}

// Нова картка клієнта з анкети — лише планувальник і адміністратор; терапевт бачить відмову без форми й без панелі
// чернетки (AC-CARD-06, AC-INTAKE-09).
// Ту саму перевірку робить і дія createClientCard: сторінка — лише зручність.
// ?draft=<id> — продовжити автозбережену чернетку зі списку клієнтів (ADR 0003): форма відкривається з її полями;
// чернетку читає RLS client_drafts_select_staff, тож чужу роль чи неіснуючий id сторінка просто не знаходить.
export default async function NewClientCardPage(props?: PageProps<"/clients/new">) {
  const viewer = await requireViewer();
  const forbidden = cardRoleError(viewer.role);
  const query = (await props?.searchParams) ?? {};
  const draft = await loadDraft(viewer.supabase, forbidden ? null : draftIdOrNull(query.draft));

  return (
    <>
      <Nav email={viewer.email} role={viewer.role} current="/clients" />
      <main className="mx-auto flex w-full max-w-content flex-1 flex-col gap-6 px-6 py-6">
        <h1 className="text-xl font-semibold tracking-tight">New client card</h1>
        {forbidden ? (
          <ActionAlerts error={CARD_MESSAGES[forbidden]} />
        ) : (
          <>
            {draft ? (
              <Alert role="status" className="max-w-2xl" data-testid="continuing-draft">
                <FilePenLineIcon strokeWidth={1.5} aria-hidden="true" />
                <AlertTitle>{CONTINUING_DRAFT}</AlertTitle>
                <AlertDescription>{CONTINUING_DRAFT_HINT}</AlertDescription>
              </Alert>
            ) : null}
            <ClientCardForm
              key={draft?.id ?? "new"}
              today={practiceDate(new Date())}
              requestDraft={requestIntakeDraft}
              savedDraft={draft ? { id: draft.id, values: rowToCardForm(draft) } : null}
            />
          </>
        )}
      </main>
    </>
  );
}
