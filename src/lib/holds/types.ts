// Рядки таблиць зрізу 1 у тому вигляді, у якому їх читають сторінки (див. supabase/migrations/…_slot_holds.sql).

export type Role = "admin" | "scheduler" | "therapist";

/** Користувач увійшов, але ролі не має (AC-CARD-11; правило про ролі в матриці прав PM). */
export const NO_ROLE_MESSAGE = "Your account has no access yet. Contact an administrator.";

export interface TherapistRow {
  id: string;
  name: string;
  email: string;
}

export interface SlotRow {
  id: string;
  therapist_id: string;
  starts_at: string;
  ends_at: string;
}

export interface HoldRow {
  id: string;
  slot_id: string;
  client_id: string;
  created_at: string;
  expires_at: string;
  confirmed_at: string | null;
  released_at: string | null;
}

/**
 * Рядки утримань з вкладеним слотом (select … slots!inner(…)) — окремо утримання й слоти, як їх приймають модулі
 * зрізу 1 (buildHoldsList, buildClientSessions).
 */
export function splitHoldRows(rows: readonly (HoldRow & { slots: SlotRow })[]): { holds: HoldRow[]; slots: SlotRow[] } {
  return {
    holds: rows.map(({ id, slot_id, client_id, created_at, expires_at, confirmed_at, released_at }) => ({
      id,
      slot_id,
      client_id,
      created_at,
      expires_at,
      confirmed_at,
      released_at,
    })),
    slots: rows.map((row) => row.slots),
  };
}

export interface ClientRow {
  id: string;
  name: string;
  /** У дитини власного email немає — контакт є email опікуна (AC-CARD-02). */
  email: string | null;
  guardian_email?: string | null;
}

/** Клієнт у розкладі терапевта: лише ім'я, без email (AC-HOLD-40). */
export type ClientName = Pick<ClientRow, "id" | "name">;

/** Контакт поруч з ім'ям клієнта: email дорослого або email опікуна дитини (AC-CARD-02). */
export function clientContact(client: Partial<Pick<ClientRow, "email" | "guardian_email">>): string {
  if (client.email) return client.email;
  return client.guardian_email ? `guardian: ${client.guardian_email}` : "";
}

export function isStaff(role: Role | null | undefined): boolean {
  return role === "scheduler" || role === "admin";
}

/** Сторінки слотів і утримань планувальника — лише для планувальника й адміністратора (AC-HOLD-44). */
export const STAFF_PAGE_ONLY = "Only schedulers and admins can view this page.";

export function staffPageError(role: Role | null | undefined): string | null {
  return isStaff(role) ? null : STAFF_PAGE_ONLY;
}
