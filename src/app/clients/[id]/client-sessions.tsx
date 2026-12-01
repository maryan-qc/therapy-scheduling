import { CalendarXIcon } from "lucide-react";
import { HoldCountdown } from "@/app/_components/hold-countdown";
import { TimeZoneNote } from "@/app/_components/time-zone-note";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ClientSession, ClientSessions } from "@/lib/holds/client-sessions";
import { formatPracticeDateTime, formatPracticeTime, practiceDate } from "@/lib/holds/time";

export const NO_UPCOMING_SESSIONS = "No upcoming sessions.";
export const NO_PAST_SESSIONS = "No past sessions.";
/** Терапевт бачить лише свої прийоми з клієнтом (RLS), тож список свідомо неповний — кажемо про це прямо. */
export const OWN_SESSIONS_ONLY = "Only your sessions with this client are shown.";

function SessionList({
  title,
  sessions,
  empty,
  upcoming,
  now,
}: {
  title: string;
  sessions: ClientSession[];
  empty: string;
  upcoming: boolean;
  now: number;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {sessions.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <CalendarXIcon className="size-4" aria-hidden="true" />
          {empty}
        </p>
      ) : (
        <Card className="gap-0 py-0">
          <Table>
            <TableHeader>
              {/* Однакові ширини перших колонок вирівнюють Upcoming і Past одна під одною, як дні в розкладі терапевта. */}
              <TableRow>
                <TableHead className="w-32">Date</TableHead>
                <TableHead className="w-36">Time</TableHead>
                <TableHead className="w-28">Duration</TableHead>
                <TableHead className={upcoming ? "w-48" : undefined}>Therapist</TableHead>
                {upcoming ? (
                  <>
                    <TableHead className="w-36">Status</TableHead>
                    <TableHead>Held until</TableHead>
                  </>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {sessions.map((session) => (
                <TableRow key={session.holdId} data-testid="session-row">
                  <TableCell className="tabular-nums">{practiceDate(new Date(session.startsAt))}</TableCell>
                  <TableCell className="tabular-nums">
                    {formatPracticeTime(session.startsAt)}–{formatPracticeTime(session.endsAt)}
                  </TableCell>
                  <TableCell className="tabular-nums">{`${session.minutes} min`}</TableCell>
                  <TableCell>{session.therapistName}</TableCell>
                  {upcoming ? (
                    <>
                      <TableCell data-testid="session-status">
                        <StatusBadge status={session.status} />
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {session.heldUntil ? (
                          <>
                            {formatPracticeDateTime(session.heldUntil)}
                            <HoldCountdown until={session.heldUntil} now={now} />
                          </>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </section>
  );
}

/**
 * Прийоми клієнта під його карткою: наступні (з утриманнями, що чекають підтвердження) і минулі — дата, час,
 * тривалість, терапевт. Час — у поясі практики, і пояс підписано (DESIGN.md, розділ 7).
 */
export function ClientSessionsSection({
  sessions,
  ownOnly,
  now,
}: {
  sessions: ClientSessions;
  /** Дивиться терапевт: у списку лише його прийоми з клієнтом. */
  ownOnly: boolean;
  now: number;
}) {
  return (
    <section aria-labelledby="sessions-heading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="sessions-heading" className="text-base font-semibold">
          Sessions
        </h2>
        <TimeZoneNote />
        {ownOnly ? <p className="text-small text-muted-foreground">{OWN_SESSIONS_ONLY}</p> : null}
      </div>
      <SessionList title="Upcoming" sessions={sessions.upcoming} empty={NO_UPCOMING_SESSIONS} upcoming now={now} />
      <SessionList title="Past" sessions={sessions.past} empty={NO_PAST_SESSIONS} upcoming={false} now={now} />
    </section>
  );
}
