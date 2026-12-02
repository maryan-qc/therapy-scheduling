import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { ActionAlerts } from "@/app/_components/action-alerts";
import { Nav } from "@/app/_components/nav";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  CARD_COLUMNS,
  CARD_NOT_FOUND,
  clientTypeLabel,
  NO_ACCESS_TO_CLIENT,
  NOT_PROVIDED,
  type ClientCardRow,
} from "@/lib/clients/card";
import { INSURANCE_MESSAGES, INSURANCE_SAVED, type InsuranceErrorCode } from "@/lib/clients/insurance";
import { buildClientSessions, type ClientSessions } from "@/lib/holds/client-sessions";
import { CONFIRM_MESSAGES } from "@/lib/holds/messages";
import { isStaff, splitHoldRows } from "@/lib/holds/types";
import { allRows } from "@/lib/supabase/all-rows";
import { requireViewer } from "@/lib/supabase/viewer";
import { setInsuranceStatus } from "@/app/clients/actions";
import { confirmHold } from "@/app/slots/actions";
import { ClientSessionsSection } from "./client-sessions";
import { InsuranceSection } from "./insurance-section";

type Supabase = Awaited<ReturnType<typeof requireViewer>>["supabase"];

/**
 * Прийоми клієнта: його утримання разом зі слотами й імена терапевтів — під тим самим RLS, що й картка. Планувальник
 * і адміністратор отримують усі утримання клієнта, терапевт — лише підтверджені й ще активні на своїх слотах (holds_select)
 * і лише свій рядок терапевта. Звільнені утримання — не прийоми, їх не читаємо.
 * Час класифікації беремо після читання: утримання, що спливло, поки йшли запити, вже не «Held»; той самий час отримує
 * відлік «Held until».
 */
async function readSessions(supabase: Supabase, clientId: string): Promise<{ sessions: ClientSessions; now: number }> {
  const [rows, therapists] = await Promise.all([
    allRows((from, to) =>
      supabase
        .from("holds")
        .select(
          "id, slot_id, client_id, created_at, expires_at, confirmed_at, released_at, slots!inner(id, therapist_id, starts_at, ends_at)",
        )
        .eq("client_id", clientId)
        .is("released_at", null)
        .order("created_at")
        .order("id")
        .range(from, to),
    ),
    allRows((from, to) => supabase.from("therapists").select("id, name").order("id").range(from, to)),
  ]);
  const { holds, slots } = splitHoldRows(rows);
  const now = new Date();
  return { sessions: buildClientSessions(holds, slots, therapists, now), now: now.getTime() };
}

// Результат дії з адреси (?ok= / ?error=): тексти — з AC. Підтвердження з розділу Sessions повертає сюди ті самі коди,
// що й на /slots і /holds (confirm.<код функції бази confirm_hold>).
const CONFIRM_RESULTS: Record<string, string> = Object.fromEntries(
  Object.entries(CONFIRM_MESSAGES).map(([code, text]) => [`confirm.${code}`, text]),
);
const OK_MESSAGES: Record<string, string> = {
  created: "Client created.",
  insurance: INSURANCE_SAVED,
  "confirm.OK": CONFIRM_MESSAGES.OK,
};
const errorMessage = (code: unknown): string | undefined =>
  typeof code !== "string" || code === "confirm.OK"
    ? undefined
    : (INSURANCE_MESSAGES[code as InsuranceErrorCode] ?? CONFIRM_RESULTS[code]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{value ?? <span className="text-muted-foreground">{NOT_PROVIDED}</span>}</dd>
    </>
  );
}

/** Дані анкети й статус страхування — одна сутність, одна Card (DESIGN.md, розділ 5). */
function ClientDetails({ client, staff }: { client: ClientCardRow; staff: boolean }) {
  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl font-semibold tracking-tight">{client.name}</h1>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm" data-testid="client-card">
          <Field label="Type" value={clientTypeLabel(client.client_type)} />
          <Field label="Name" value={client.name} />
          <Field label="Date of birth" value={client.date_of_birth} />
          <Field label="Session language" value={client.session_language} />
          {client.client_type === "child" ? (
            <>
              <Field label="Guardian name" value={client.guardian_name} />
              <Field label="Guardian email" value={client.guardian_email} />
            </>
          ) : (
            <Field label="Email" value={client.email} />
          )}
        </dl>
        <InsuranceSection clientId={client.id} status={client.insurance_status} canEdit={staff} action={setInsuranceStatus} />
      </CardContent>
    </Card>
  );
}

// Картка клієнта. Чужу картку терапевту не віддає база (RLS clients_select), тож для нього чужа й неіснуюча картка
// виглядають однаково — «You don't have access to this client.» без жодних даних (AC-CARD-05, 08, 14, 16);
// планувальнику й адміністратору неіснуюча — «This client card doesn't exist.» (AC-CARD-16). Запису тут немає.
export default async function ClientCardPage({ params, searchParams }: PageProps<"/clients/[id]">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const viewer = await requireViewer();
  const staff = isStaff(viewer.role);
  // Некоректний id — картки немає; помилка запиту — сторінка помилки, а не «не знайдено» чи «немає доступу».
  const { data, error } = UUID.test(id)
    ? await viewer.supabase.from("clients").select(CARD_COLUMNS).eq("id", id).maybeSingle()
    : { data: null, error: null };
  if (error) throw error;
  const client: ClientCardRow | null = data;
  const sessions = client ? await readSessions(viewer.supabase, client.id) : null;

  return (
    <>
      <Nav email={viewer.email} role={viewer.role} current="/clients" />
      <main className="mx-auto flex w-full max-w-content flex-1 flex-col gap-6 px-6 py-6">
        <Link prefetch={false} href="/clients" className={buttonVariants({ variant: "ghost", size: "sm", className: "self-start" })}>
          <ArrowLeftIcon aria-hidden="true" data-icon="inline-start" />
          {staff ? "Clients" : "My clients"}
        </Link>
        {client ? (
          <>
            <ActionAlerts ok={OK_MESSAGES[String(query.ok)]} error={errorMessage(query.error)} />
            <ClientDetails client={client} staff={staff} />
            {sessions ? (
              <ClientSessionsSection
                sessions={sessions.sessions}
                ownOnly={!staff}
                now={sessions.now}
                // Підтверджують лише планувальник і адміністратор; терапевту кнопки немає (AC-HOLD-14).
                confirm={staff ? { action: confirmHold, back: `/clients/${client.id}` } : undefined}
              />
            ) : null}
          </>
        ) : (
          <ActionAlerts error={staff ? CARD_NOT_FOUND : NO_ACCESS_TO_CLIENT} />
        )}
      </main>
    </>
  );
}
