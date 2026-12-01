import { FilePenLineIcon, Trash2Icon, UserPlusIcon, UsersIcon } from "lucide-react";
import Link from "next/link";
import { ActionAlerts } from "@/app/_components/action-alerts";
import { EmptyState } from "@/app/_components/empty-state";
import { Nav } from "@/app/_components/nav";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SubmitButton } from "@/components/ui/submit-button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  CARD_COLUMNS,
  clientTypeLabel,
  NO_CARDS_YET,
  NO_CLIENTS_YET,
  NOT_PROVIDED,
  type ClientCardRow,
} from "@/lib/clients/card";
import {
  CLIENT_DRAFT_COLUMNS,
  DRAFT_BADGE,
  DRAFT_DISCARDED,
  DRAFTS_NOTE,
  draftTitle,
  type ClientDraftRow,
} from "@/lib/clients/drafts";
import { isStaff } from "@/lib/holds/types";
import { allRows } from "@/lib/supabase/all-rows";
import { requireViewer } from "@/lib/supabase/viewer";
import { discardClientDraft } from "./actions";

function Value({ children }: { children: string | null }) {
  return children ? <>{children}</> : <span className="text-muted-foreground">{NOT_PROVIDED}</span>;
}

const OK_MESSAGES: Record<string, string> = { "draft-discarded": DRAFT_DISCARDED };

/** Позначка чернетки: слово й маркер-олівець, не лише колір (DESIGN.md, «Статуси»). */
function DraftBadge() {
  return (
    <Badge variant="secondary" data-testid="draft-badge">
      <FilePenLineIcon aria-hidden="true" data-icon="inline-start" />
      {DRAFT_BADGE}
    </Badge>
  );
}

/** Рядок чернетки (ADR 0003): над картками, з позначкою «Draft»; відкрити — форма нової картки з цією чернеткою. */
function DraftRow({ draft }: { draft: ClientDraftRow }) {
  const child = draft.client_type === "child";
  return (
    <TableRow data-testid="client-draft-row" className="bg-muted/40 hover:bg-muted/60">
      <TableCell>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/clients/new?draft=${draft.id}`}
            className="font-medium italic underline-offset-3 hover:underline"
          >
            {draftTitle(draft)}
          </Link>
          <DraftBadge />
        </div>
      </TableCell>
      <TableCell>
        {draft.client_type ? clientTypeLabel(draft.client_type) : <Value>{null}</Value>}
      </TableCell>
      <TableCell className="tabular-nums">
        <Value>{draft.date_of_birth}</Value>
      </TableCell>
      <TableCell>
        <Value>{draft.session_language}</Value>
      </TableCell>
      <TableCell>{child ? <span className="text-muted-foreground">—</span> : <Value>{draft.email}</Value>}</TableCell>
      <TableCell>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {child ? (
            <Value>
              {draft.guardian_name || draft.guardian_email
                ? `${draft.guardian_name ?? NOT_PROVIDED} (${draft.guardian_email ?? NOT_PROVIDED})`
                : null}
            </Value>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
          <div className="flex items-center gap-1">
            <Link href={`/clients/new?draft=${draft.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Continue
            </Link>
            <form action={discardClientDraft}>
              <input type="hidden" name="draft_id" value={draft.id} />
              <SubmitButton
                variant="ghost"
                size="sm"
                icon={<Trash2Icon aria-hidden="true" data-icon="inline-start" />}
                aria-label={`Discard draft ${draftTitle(draft)}`}
              >
                Discard
              </SubmitButton>
            </form>
          </div>
        </div>
      </TableCell>
    </TableRow>
  );
}

// Картки клієнтів: планувальник і адміністратор бачать усі (AC-CARD-10), терапевт — лише своїх клієнтів з усіма даними
// анкети (AC-CARD-04, AC-CARD-08, AC-CARD-14) або порожній стан (AC-CARD-09; для персоналу — AC-CARD-15). Рядки фільтрує RLS (clients_select), не сторінка.
// Планувальник і адміністратор бачать ще й автозбережені чернетки з тексту звернення — угорі, з позначкою «Draft»
// (ADR 0003); терапевт чернеток не бачить (RLS client_drafts_select_staff, і сторінка їх для нього не запитує).
export default async function ClientsPage(props?: PageProps<"/clients">) {
  const viewer = await requireViewer();
  const staff = isStaff(viewer.role);
  const query = (await props?.searchParams) ?? {};
  const [clients, drafts]: [ClientCardRow[], ClientDraftRow[]] = await Promise.all([
    allRows<ClientCardRow>((from, to) =>
      viewer.supabase.from("clients").select(CARD_COLUMNS).order("name").order("id").range(from, to),
    ),
    staff
      ? allRows<ClientDraftRow>((from, to) =>
          viewer.supabase
            .from("client_drafts")
            .select(CLIENT_DRAFT_COLUMNS)
            .order("created_at", { ascending: false })
            .order("id")
            .range(from, to),
        ).catch((): ClientDraftRow[] => []) // чернетки — не головне на сторінці: їх збій не ховає список карток
      : Promise.resolve([]),
  ]);

  return (
    <>
      <Nav email={viewer.email} role={viewer.role} current="/clients" />
      <main className="mx-auto flex w-full max-w-content flex-1 flex-col gap-6 px-6 py-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-xl font-semibold tracking-tight">{staff ? "Clients" : "My clients"}</h1>
          {staff ? (
            <Link href="/clients/new" className={buttonVariants()}>
              <UserPlusIcon aria-hidden="true" data-icon="inline-start" />
              New client card
            </Link>
          ) : null}
        </div>
        <ActionAlerts ok={OK_MESSAGES[String(query.ok)]} />
        {drafts.length > 0 ? (
          <p className="flex items-start gap-2 text-small text-muted-foreground" data-testid="drafts-note">
            <FilePenLineIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {DRAFTS_NOTE}
          </p>
        ) : null}
        {clients.length === 0 && drafts.length === 0 ? (
          <EmptyState
            icon={<UsersIcon aria-hidden="true" />}
            title={staff ? NO_CARDS_YET : NO_CLIENTS_YET}
            testId="clients-empty"
          />
        ) : (
          <Card className="gap-0 py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Date of birth</TableHead>
                  <TableHead>Session language</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Guardian</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {drafts.map((draft) => (
                  <DraftRow key={draft.id} draft={draft} />
                ))}
                {clients.map((client) => (
                  <TableRow key={client.id} data-testid="client-row">
                    <TableCell>
                      <Link href={`/clients/${client.id}`} className="font-medium underline-offset-3 hover:underline">
                        {client.name}
                      </Link>
                    </TableCell>
                    <TableCell>{clientTypeLabel(client.client_type)}</TableCell>
                    <TableCell className="tabular-nums">
                      <Value>{client.date_of_birth}</Value>
                    </TableCell>
                    <TableCell>
                      <Value>{client.session_language}</Value>
                    </TableCell>
                    <TableCell>
                      {client.client_type === "child" ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        <Value>{client.email}</Value>
                      )}
                    </TableCell>
                    <TableCell>
                      {client.client_type === "child" ? (
                        `${client.guardian_name} (${client.guardian_email})`
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </main>
    </>
  );
}
