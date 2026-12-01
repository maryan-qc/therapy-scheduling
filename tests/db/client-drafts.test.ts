// Автозбережені чернетки карток (ADR 0004, міграція 20261201120000_client_drafts.sql) напряму через базу (Data API з
// токеном користувача): читати, створювати й відкидати чернетки можуть лише планувальник і адміністратор — ті самі
// ролі, що створюють картки (AC-CARD-06, AC-INTAKE-09). Терапевт, користувач без ролі й відвідувач без входу чернеток
// не бачать, не створюють і не видаляють; update — без GRANT; автора (created_by) підставляє база. Чернетка — не
// картка: у public.clients нічого не з'являється, доки людина не створить картку (AC-INTAKE-03).
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./supabase-pglite";

let t: TestDb;
let scheduler1: string;
let admin: string;
let therapist1: string;
let newuser1: string;

const INSERT = `insert into public.client_drafts
  (client_type, name, date_of_birth, session_language, email, guardian_name, guardian_email)
  values ($1, $2, $3, $4, $5, $6, $7)`;
// Повна чернетка AC-INTAKE-01 і неповна AC-INTAKE-04 (без дати й мови).
const CLIENT_TEN = ["adult", "Client Ten", "1990-05-14", "English", "client10@example.test", null, null];
const INCOMPLETE = ["adult", "Client Twelve", null, null, "client12@example.test", null, null];

const draftsSeenBy = (userId: string) =>
  t.asUser<{ name: string | null }>(userId, "select name from public.client_drafts order by name");
const allDrafts = () =>
  t.asService<{ id: string; name: string | null; created_by: string | null }>(
    "select id, name, created_by from public.client_drafts order by name",
  );
const clientsCount = async () =>
  Number((await t.asService<{ n: string }>("select count(*) as n from public.clients"))[0].n);

/** Чернетка від імені планувальника (як дія requestIntakeDraft); повертає її id. */
async function seedDraft(values: unknown[] = CLIENT_TEN): Promise<string> {
  await t.asUser(scheduler1, INSERT, values);
  const rows = await allDrafts();
  return rows[rows.length - 1].id;
}

beforeAll(async () => {
  t = await createTestDb();
  scheduler1 = t.users["scheduler1@example.test"];
  admin = t.users["admin@example.test"];
  therapist1 = t.users["therapist1@example.test"];
  newuser1 = t.users["newuser1@example.test"];
});

beforeEach(async () => {
  await t.asService("delete from public.client_drafts");
});

describe("автозбережені чернетки карток (client_drafts)", () => {
  it("AC-INTAKE-03: планувальник зберігає повну й неповну чернетку — вони є в client_drafts, а карток клієнтів не додалося", async () => {
    const before = await clientsCount();

    await t.asUser(scheduler1, INSERT, CLIENT_TEN);
    await t.asUser(scheduler1, INSERT, INCOMPLETE);

    expect((await draftsSeenBy(scheduler1)).map((d) => d.name)).toEqual(["Client Ten", "Client Twelve"]);
    expect(await clientsCount()).toBe(before);
    // Автор — завжди той, хто зберіг, навіть якщо його не передано.
    expect((await allDrafts()).map((d) => d.created_by)).toEqual([scheduler1, scheduler1]);
  });

  it("AC-INTAKE-03: адміністратор бачить чернетки планувальника й може відкинути чернетку", async () => {
    const id = await seedDraft();

    expect((await draftsSeenBy(admin)).map((d) => d.name)).toEqual(["Client Ten"]);
    await t.asUser(admin, "delete from public.client_drafts where id = $1", [id]);
    expect(await allDrafts()).toEqual([]);
  });

  it("AC-INTAKE-09: терапевт не бачить, не створює й не відкидає чернетки — у client_drafts нічого не змінюється", async () => {
    const id = await seedDraft();
    const before = await allDrafts();

    expect(await draftsSeenBy(therapist1)).toEqual([]);
    await expect(t.asUser(therapist1, INSERT, INCOMPLETE)).rejects.toMatchObject({ code: "42501" });
    // delete без доступу до рядка за RLS — 0 рядків, без помилки: перевіряємо, що чернетка лишилась. Окремо — delete
    // без WHERE: він не читає рядків, тож політика select його не зупиняє, лише сама політика delete.
    await t.asUser(therapist1, "delete from public.client_drafts where id = $1", [id]);
    await t.asUser(therapist1, "delete from public.client_drafts");

    expect(await allDrafts()).toEqual(before);
  });

  it("AC-INTAKE-09: користувач без ролі й відвідувач без входу не бачать і не створюють чернеток", async () => {
    await seedDraft();
    const before = await allDrafts();

    expect(await draftsSeenBy(newuser1)).toEqual([]);
    await expect(t.asUser(newuser1, INSERT, INCOMPLETE)).rejects.toMatchObject({ code: "42501" });
    await expect(t.asAnon("select name from public.client_drafts")).rejects.toMatchObject({ code: "42501" });
    await expect(t.asAnon(INSERT, INCOMPLETE)).rejects.toMatchObject({ code: "42501" });

    expect(await allDrafts()).toEqual(before);
  });

  it("AC-INTAKE-03: чернетку не редагують і не підписують чужим іменем — update і created_by без GRANT", async () => {
    const id = await seedDraft();
    const before = await allDrafts();

    await expect(
      t.asUser(scheduler1, "update public.client_drafts set name = 'Changed' where id = $1", [id]),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      t.asUser(scheduler1, "insert into public.client_drafts (name, created_by) values ('Client Ten', $1)", [admin]),
    ).rejects.toMatchObject({ code: "42501" });

    expect(await allDrafts()).toEqual(before);
  });

  it("AC-INTAKE-03: значення чернетки — у тих самих межах, що й форма: тип, мова й довжини перевіряє база", async () => {
    await expect(
      t.asUser(scheduler1, INSERT, ["teen", "Client Ten", null, null, null, null, null]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      t.asUser(scheduler1, INSERT, ["adult", "Client Ten", null, "French", null, null, null]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      t.asUser(scheduler1, INSERT, ["adult", "x".repeat(201), null, null, null, null, null]),
    ).rejects.toMatchObject({ code: "23514" });

    expect(await allDrafts()).toEqual([]);
  });
});
