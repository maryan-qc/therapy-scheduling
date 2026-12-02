// Прийоми клієнта в його картці (/clients/[id]): наступні й минулі сеанси — коли, скільки тривають і з ким.
// Прохання власника продукту поза вимогами PM. Правила доступу ті самі: сторінка читає утримання під RLS holds_select —
// планувальник і адміністратор отримують прийоми клієнта в усіх терапевтів, терапевт — лише свої з ним (матриця прав PM:
// утримання й сеанси терапевт бачить лише у своєму розкладі; межу доводить tests/db/client-sessions.test.ts).
import { hasStarted, holdStatus } from "./status";
import type { HoldRow, SlotRow, TherapistRow } from "./types";

export interface ClientSession {
  holdId: string;
  startsAt: string;
  endsAt: string;
  /** Тривалість у хвилинах — від початку до кінця слоту. */
  minutes: number;
  therapistName: string;
  /** «Confirmed» — сеанс; «Held» — утримано й чекає підтвердження (буває лише серед наступних). */
  status: "Held" | "Confirmed";
  /** До коли утримано — лише для «Held». */
  heldUntil: string | null;
}

export interface ClientSessions {
  /** Слот ще не почався: підтверджені сеанси й ще активні утримання, від найближчого. */
  upcoming: ClientSession[];
  /** Слот уже почався (з моменту початку включно): лише підтверджені сеанси, від найновішого. */
  past: ClientSession[];
}

const time = (iso: string) => new Date(iso).getTime();

/**
 * Прийоми клієнта з його утримань. Прострочене чи звільнене утримання — не прийом. «Held», слот якого вже почався,
 * сеансом так і не став (підтвердити його вже не можна — SLOT_STARTED), тож його немає ніде. Утримання, слота якого
 * сторінка не отримала, пропускаємо; терапевт, якого не видно, — «—».
 */
export function buildClientSessions(
  holds: readonly HoldRow[],
  slots: readonly SlotRow[],
  therapists: readonly Pick<TherapistRow, "id" | "name">[],
  now: Date,
): ClientSessions {
  const slotById = new Map(slots.map((slot) => [slot.id, slot]));
  const therapistName = new Map(therapists.map((therapist) => [therapist.id, therapist.name]));
  const upcoming: ClientSession[] = [];
  const past: ClientSession[] = [];

  for (const hold of holds) {
    const slot = slotById.get(hold.slot_id);
    const status = holdStatus(hold, now);
    if (!slot || hold.released_at || status === "Expired") continue;
    const started = hasStarted(slot, now);
    if (started && status === "Held") continue;
    (started ? past : upcoming).push({
      holdId: hold.id,
      startsAt: slot.starts_at,
      endsAt: slot.ends_at,
      minutes: Math.round((time(slot.ends_at) - time(slot.starts_at)) / 60_000),
      therapistName: therapistName.get(slot.therapist_id) ?? "—",
      status,
      heldUntil: status === "Held" ? hold.expires_at : null,
    });
  }

  upcoming.sort((a, b) => time(a.startsAt) - time(b.startsAt));
  past.sort((a, b) => time(b.startsAt) - time(a.startsAt));
  return { upcoming, past };
}
