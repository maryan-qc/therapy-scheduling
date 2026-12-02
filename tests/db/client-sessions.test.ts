// Прийоми клієнта в картці (/clients/[id]) напряму через базу під RLS — та сама вибірка, що й на сторінці: утримання
// клієнта разом зі слотами (inner join) і рядки терапевтів. Планувальник отримує прийоми клієнта в усіх терапевтів,
// терапевт — лише свої підтверджені й ще активні, відвідувач без входу — нічого. Правил доступу PR не змінює; тест
// доводить межу для нового екрана. Утримання зсуваємо відносно now(), як і в client-access.test.ts.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./supabase-pglite";

let t: TestDb;
let client: string;
let scheduler1: string;
let therapist1: string;
let therapist2: string;

/** Та сама вибірка, що й readSessions на сторінці: утримання клієнта без звільнених разом зі слотом (inner join). */
const SESSIONS_SQL = `select h.id from public.holds as h join public.slots as s on s.id = h.slot_id
  where h.client_id = $1 and h.released_at is null order by s.starts_at`;

/** Терапевт кожного утримання (email) — в обхід RLS, лише щоб назвати рядки, які отримав користувач. */
const THERAPIST_OF_HOLD_SQL = `select h.id, th.email from public.holds as h join public.slots as s on s.id = h.slot_id
  join public.therapists as th on th.id = s.therapist_id where h.client_id = $1`;

/** Терапевти (email) прийомів, які користувач отримав під RLS, — у порядку часу слотів. */
async function sessionsSeenBy(userId: string): Promise<string[]> {
  const seen = await t.asUser<{ id: string }>(userId, SESSIONS_SQL, [client]);
  const therapistOf = new Map(
    (await t.asService<{ id: string; email: string }>(THERAPIST_OF_HOLD_SQL, [client])).map((row) => [row.id, row.email]),
  );
  return seen.map((row) => therapistOf.get(row.id) ?? "?");
}

/** Слот терапевта, що починається через `hoursFromNow` годин від поточної години (від'ємне — уже почався). */
async function slotAt(therapistEmail: string, hoursFromNow: number): Promise<string> {
  const [row] = await t.asService<{ id: string }>(
    `insert into public.slots (therapist_id, starts_at, ends_at)
     select th.id, date_trunc('hour', now()) + make_interval(hours => $2),
            date_trunc('hour', now()) + make_interval(hours => $2) + interval '60 minutes'
     from public.therapists as th where th.email = $1
     on conflict (therapist_id, starts_at) do update set ends_at = excluded.ends_at
     returning id`,
    [therapistEmail, hoursFromNow],
  );
  return row.id;
}

/** Утримання клієнта, створене `hoursAgo` годин тому: до 24 — «Held», від 24 — «Expired»; `confirmed` — сеанс. */
async function holdFor(slot: string, hoursAgo: number, confirmed = false) {
  await t.asService(
    `insert into public.holds (slot_id, client_id, created_at, expires_at, confirmed_at)
     values ($1, $2, now() - make_interval(hours => $3), now() - make_interval(hours => $3) + interval '1440 minutes',
             case when $4 then now() - make_interval(hours => $3) + interval '10 minutes' end)`,
    [slot, client, hoursAgo, confirmed],
  );
}

beforeAll(async () => {
  t = await createTestDb();
  scheduler1 = t.users["scheduler1@example.test"];
  therapist1 = t.users["therapist1@example.test"];
  therapist2 = t.users["therapist2@example.test"];
  [{ id: client }] = await t.asService<{ id: string }>(
    `insert into public.clients (client_type, name, date_of_birth, session_language, email)
     values ('adult', 'Client Sessions', '1990-03-15', 'English', 'client.sessions@example.test') returning id`,
  );
}, 60_000);

beforeEach(async () => {
  await t.asService("delete from public.holds");
  await holdFor(await slotAt("therapist1@example.test", -72), 100, true); // минулий сеанс у therapist1
  await holdFor(await slotAt("therapist2@example.test", -48), 80, true); // минулий сеанс у therapist2
  await holdFor(await slotAt("therapist1@example.test", 48), 2, true); // наступний сеанс у therapist1
  await holdFor(await slotAt("therapist2@example.test", 72), 1); // утримання у therapist2, чекає підтвердження
  await holdFor(await slotAt("therapist1@example.test", 96), 30); // прострочене утримання у therapist1
});

describe("прийоми клієнта в картці напряму через базу (RLS)", () => {
  it("планувальник отримує утримання клієнта в усіх терапевтів; прострочене сторінка відкидає сама", async () => {
    expect(await sessionsSeenBy(scheduler1)).toEqual([
      "therapist1@example.test",
      "therapist2@example.test",
      "therapist1@example.test",
      "therapist2@example.test",
      "therapist1@example.test",
    ]);
  });

  it("терапевт отримує лише свої прийоми з клієнтом: чужих сеансів і власного простроченого утримання немає", async () => {
    expect(await sessionsSeenBy(therapist1)).toEqual(["therapist1@example.test", "therapist1@example.test"]);
    expect(await sessionsSeenBy(therapist2)).toEqual(["therapist2@example.test", "therapist2@example.test"]);
  });

  it("терапевт бачить лише власний рядок терапевта, тож імені колеги в прийомах не отримає", async () => {
    const seen = await t.asUser<{ email: string }>(therapist1, "select email from public.therapists");

    expect(seen.map((row) => row.email)).toEqual(["therapist1@example.test"]);
  });

  it("відвідувач без входу не читає ні утримань, ні слотів", async () => {
    await expect(t.asAnon("select id from public.holds where client_id = $1", [client])).rejects.toThrow(
      /permission denied/,
    );
    await expect(t.asAnon("select id from public.slots")).rejects.toThrow(/permission denied/);
  });
});
