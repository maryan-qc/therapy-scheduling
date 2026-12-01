"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { startLiveRefresh, type LiveRefreshEnv } from "@/lib/live-refresh";

// Поле, у яке людина щось вводить чи вибирає: поки фокус тут, сторінку не перечитуємо (src/lib/live-refresh.ts).
const EDITING =
  "input:not([type=hidden]):not([type=submit]):not([type=button]), textarea, select, [contenteditable=true]";

// Сторінка входу даних не показує — там нічого не перечитуємо.
const WITHOUT_LIVE_DATA = new Set(["/login"]);

function browserEnv(): LiveRefreshEnv {
  return {
    isVisible: () => document.visibilityState === "visible",
    isOnline: () => navigator.onLine,
    isBusy: () =>
      Boolean(document.activeElement?.matches(EDITING)) || document.querySelector("[aria-busy=true]") !== null,
    onReturn: (listener) => {
      window.addEventListener("focus", listener);
      window.addEventListener("online", listener);
      document.addEventListener("visibilitychange", listener);
      return () => {
        window.removeEventListener("focus", listener);
        window.removeEventListener("online", listener);
        document.removeEventListener("visibilitychange", listener);
      };
    },
    now: () => Date.now(),
  };
}

/**
 * Живе оновлення всіх сторінок застосунку (ADR 0003): стоїть у кореневому layout, тож працює на кожній сторінці й не
 * перезапускається під час переходів. router.refresh() перечитує серверні компоненти й зберігає стан клієнтських
 * (введене у формах, прокрутку). Нічого не рендерить.
 */
export function LiveRefresh() {
  const router = useRouter();
  const enabled = !WITHOUT_LIVE_DATA.has(usePathname());
  useEffect(() => {
    if (!enabled) return;
    return startLiveRefresh(() => router.refresh(), browserEnv());
  }, [enabled, router]);
  return null;
}
