// Прийоми клієнта в картці (src/lib/holds/client-sessions.ts): що вважається наступним і минулим прийомом, порядок,
// тривалість і терапевт. Хто які утримання отримує — RLS, tests/db/client-sessions.test.ts.
import { describe, expect, it } from "vitest";
import { buildClientSessions } from "@/lib/holds/client-sessions";
import { splitHoldRows, type SlotRow } from "@/lib/holds/types";
import { at, hold, now, slot } from "./fixtures";

const therapists = [
  { id: "therapist-1", name: "Therapist One" },
  { id: "therapist-2", name: "Therapist Two" },
];
const NOW = now("2026-12-02", "12:00");
const confirmed = (date: string) => ({ confirmedAt: at(date, "11:00") });

describe("прийоми клієнта в картці", () => {
  it("підтверджений сеанс до початку слоту — наступний, з моменту початку — минулий; дата, межі, тривалість, терапевт", () => {
    const slots = [
      slot("s-past", "2026-11-30", "09:00"),
      slot("s-now", "2026-12-02", "12:00"),
      slot("s-next", "2026-12-04", "09:00", "therapist-2"),
    ];
    const holds = [
      hold("h-past", "s-past", at("2026-11-28", "10:00"), confirmed("2026-11-28")),
      hold("h-now", "s-now", at("2026-12-01", "10:00"), confirmed("2026-12-01")),
      hold("h-next", "s-next", at("2026-12-02", "10:00"), confirmed("2026-12-02")),
    ];

    const { upcoming, past } = buildClientSessions(holds, slots, therapists, NOW);

    expect(upcoming).toEqual([
      {
        holdId: "h-next",
        startsAt: at("2026-12-04", "09:00"),
        endsAt: at("2026-12-04", "10:00"),
        minutes: 60,
        therapistName: "Therapist Two",
        status: "Confirmed",
        heldUntil: null,
      },
    ]);
    expect(past.map((session) => session.holdId)).toEqual(["h-now", "h-past"]);
    expect(past.every((session) => session.status === "Confirmed" && session.heldUntil === null)).toBe(true);
  });

  it("ще активне утримання — серед наступних як «Held» з часом, до якого утримано", () => {
    const created = at("2026-12-02", "10:00");
    const { upcoming, past } = buildClientSessions(
      [hold("h-held", "s-next", created)],
      [slot("s-next", "2026-12-05", "09:00")],
      therapists,
      NOW,
    );

    expect(upcoming).toHaveLength(1);
    expect(upcoming[0]).toMatchObject({ status: "Held", heldUntil: at("2026-12-03", "10:00"), therapistName: "Therapist One" });
    expect(past).toEqual([]);
  });

  it("прострочене чи звільнене утримання — не прийом", () => {
    const slots = [slot("s-a", "2026-12-05", "09:00"), slot("s-b", "2026-12-05", "10:00")];
    const holds = [
      hold("h-expired", "s-a", at("2026-11-30", "10:00")), // 1440 хвилин минули 2026-12-01 о 10:00
      hold("h-released", "s-b", at("2026-12-02", "10:00"), { releasedAt: at("2026-12-02", "11:00") }),
    ];

    expect(buildClientSessions(holds, slots, therapists, NOW)).toEqual({ upcoming: [], past: [] });
  });

  it("«Held», слот якого вже почався, сеансом не став — його немає ні серед наступних, ні серед минулих", () => {
    const { upcoming, past } = buildClientSessions(
      [hold("h-late", "s-started", at("2026-12-02", "09:00"))], // утримання ще діє, але слот почався об 11:00
      [slot("s-started", "2026-12-02", "11:00")],
      therapists,
      NOW,
    );

    expect(upcoming).toEqual([]);
    expect(past).toEqual([]);
  });

  it("наступні — від найближчого, минулі — від найновішого; тривалість — з меж слоту", () => {
    const short: SlotRow = {
      id: "s-short",
      therapist_id: "therapist-1",
      starts_at: at("2026-12-06", "09:00"),
      ends_at: at("2026-12-06", "09:50"),
    };
    const slots = [
      short,
      slot("s-later", "2026-12-09", "09:00"),
      slot("s-old", "2026-11-20", "09:00"),
      slot("s-recent", "2026-11-27", "09:00"),
    ];
    const holds = [
      hold("h-later", "s-later", at("2026-12-02", "10:00"), confirmed("2026-12-02")),
      hold("h-old", "s-old", at("2026-11-18", "10:00"), confirmed("2026-11-18")),
      hold("h-short", "s-short", at("2026-12-02", "10:00"), confirmed("2026-12-02")),
      hold("h-recent", "s-recent", at("2026-11-25", "10:00"), confirmed("2026-11-25")),
    ];

    const { upcoming, past } = buildClientSessions(holds, slots, therapists, NOW);

    expect(upcoming.map((session) => [session.holdId, session.minutes])).toEqual([
      ["h-short", 50],
      ["h-later", 60],
    ]);
    expect(past.map((session) => session.holdId)).toEqual(["h-recent", "h-old"]);
  });

  it("утримання без слота (його не віддала база) пропускаємо; терапевт, якого не видно, — «—»", () => {
    const holds = [
      hold("h-hidden", "s-missing", at("2026-12-02", "10:00"), confirmed("2026-12-02")),
      hold("h-other", "s-other", at("2026-12-02", "10:00"), confirmed("2026-12-02")),
    ];

    const { upcoming } = buildClientSessions(holds, [slot("s-other", "2026-12-07", "09:00", "therapist-9")], therapists, NOW);

    expect(upcoming.map((session) => [session.holdId, session.therapistName])).toEqual([["h-other", "—"]]);
  });

  it("без утримань обидва списки порожні", () => {
    expect(buildClientSessions([], [], therapists, NOW)).toEqual({ upcoming: [], past: [] });
  });
});

describe("рядки утримань з вкладеним слотом", () => {
  it("діляться на утримання (лише поля утримання) і слоти в тому самому порядку", () => {
    const first = slot("s-1", "2026-12-04", "09:00");
    const second = slot("s-2", "2026-12-04", "10:00", "therapist-2");
    const holdA = hold("h-a", "s-1", at("2026-12-02", "10:00"), confirmed("2026-12-02"));
    const holdB = hold("h-b", "s-2", at("2026-12-02", "10:30"));

    expect(splitHoldRows([{ ...holdA, slots: first }, { ...holdB, slots: second }])).toEqual({
      holds: [holdA, holdB],
      slots: [first, second],
    });
  });
});
