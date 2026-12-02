"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { CONFIRM_CODES, HOLD_CODES } from "@/lib/holds/messages";
import { readCode } from "@/lib/holds/rules";
import { requireViewer } from "@/lib/supabase/viewer";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Повертаємось на сторінку, з якої прийшла форма (слоти дня, список утримань або картка клієнта, де теж можна
 * підтвердити утримання), з кодом результату в адресі. Після успіху — ще й id рядка, який змінила дія (поле changed
 * форми): сторінка коротко його підсвічує.
 */
const LOCAL = "http://local";
const BACK_PATHS = ["/slots", "/holds"];
const CLIENT_CARD = /^\/clients\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Своя сторінка, на яку можна повернутись: рівно /slots, /holds чи картка клієнта /clients/<uuid>. */
const isBackPage = (url: URL) =>
  url.origin === LOCAL && (BACK_PATHS.includes(url.pathname) || CLIENT_CARD.test(url.pathname));

function backTo(formData: FormData, key: "error" | "ok", code: string): string {
  // Перевіряємо вже розібрану адресу — те саме значення, що піде в redirect: «/slots/../..//evil.example» чи
  // «%2e%2e» після нормалізації стали б чужим сайтом. Дозволено лише свій origin і рівно /slots, /holds чи картку
  // клієнта /clients/<uuid>. Адреса, яку new URL не розбирає (наприклад, «http://["), — теж /slots, а не виняток
  // після запису в базу.
  let url: URL;
  try {
    url = new URL(String(formData.get("back") ?? "") || "/slots", LOCAL);
  } catch {
    url = new URL("/slots", LOCAL);
  }
  if (!isBackPage(url)) url = new URL("/slots", LOCAL);
  url.searchParams.delete("error");
  url.searchParams.delete("ok");
  url.searchParams.delete("changed");
  url.searchParams.set(key, code);
  const changed = String(formData.get("changed") ?? "");
  if (key === "ok" && UUID.test(changed)) url.searchParams.set("changed", changed);
  return `${url.pathname}?${url.searchParams.toString()}`;
}

function revalidateSchedule() {
  revalidatePath("/slots");
  revalidatePath("/holds");
  revalidatePath("/schedule");
}

// Утримання: усі перевірки й запис — одна транзакція у функції бази hold_slot (AC-HOLD-02…08, 17, 25, 26).
// Роль сторінка не перевіряє: терапевту відмовляє сама база (HOLD_FORBIDDEN, AC-HOLD-08).
export async function holdSlot(formData: FormData) {
  const viewer = await requireViewer();
  const clientId = String(formData.get("client_id") ?? "");
  if (!clientId) redirect(backTo(formData, "error", "hold.CLIENT_REQUIRED"));

  const { data, error } = await viewer.supabase.rpc("hold_slot", {
    p_slot_id: String(formData.get("slot_id") ?? ""),
    p_client_id: clientId,
  });
  const code = error ? "NOT_FOUND" : readCode(data, HOLD_CODES, "NOT_FOUND");
  revalidateSchedule();
  redirect(backTo(formData, code === "OK" ? "ok" : "error", `hold.${code}`));
}

// Підтвердження: перевірки й запис — функція бази confirm_hold (AC-HOLD-12…14, 19, 22, 23, 27, 36).
export async function confirmHold(formData: FormData) {
  const viewer = await requireViewer();
  const { data, error } = await viewer.supabase.rpc("confirm_hold", {
    p_hold_id: String(formData.get("hold_id") ?? ""),
  });
  const code = error ? "NOT_FOUND" : readCode(data, CONFIRM_CODES, "NOT_FOUND");
  revalidateSchedule();
  redirect(backTo(formData, code === "OK" ? "ok" : "error", `confirm.${code}`));
}
