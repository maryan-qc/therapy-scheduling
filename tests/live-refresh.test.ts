// Живе оновлення сторінок (src/lib/live-refresh.ts, ADR 0003): плановий цикл і повернення у вкладку на підставному
// середовищі браузера — без DOM і без моків модулів; час — фальшиві таймери Vitest. Плюс запобіжник: жодне посилання
// застосунку не робить prefetch, бо кожне оновлення сторінки заново підвантажувало б усі видимі посилання.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIVE_REFRESH_GAP_MS, LIVE_REFRESH_MS, startLiveRefresh, type LiveRefreshEnv } from "@/lib/live-refresh";

/** Браузер, у якому тест сам вирішує, чи видно вкладку, чи є мережа й чи людина щось вводить. */
function fakeBrowser() {
  const state = { visible: true, online: true, busy: false };
  const listeners = new Set<() => void>();
  const env: LiveRefreshEnv = {
    isVisible: () => state.visible,
    isOnline: () => state.online,
    isBusy: () => state.busy,
    onReturn: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    now: () => Date.now(),
  };
  /** Людина повернулась у вкладку чи вікно (focus, visibilitychange) або з'явилась мережа (online). */
  const comeBack = () => [...listeners].forEach((listener) => listener());
  return { state, env, listeners, comeBack };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("живе оновлення сторінок", () => {
  it("видима сторінка перечитує дані кожні 10 с, але не одразу після відкриття", () => {
    const refresh = vi.fn();
    startLiveRefresh(refresh, fakeBrowser().env);

    vi.advanceTimersByTime(LIVE_REFRESH_MS - 1);
    expect(refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2 * LIVE_REFRESH_MS);
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it("прихована вкладка, немає мережі чи людина вводить дані — сторінку не перечитуємо", () => {
    const refresh = vi.fn();
    const browser = fakeBrowser();
    startLiveRefresh(refresh, browser.env);

    for (const pause of ["visible", "online", "busy"] as const) {
      browser.state.visible = pause !== "visible";
      browser.state.online = pause !== "online";
      browser.state.busy = pause === "busy";
      vi.advanceTimersByTime(3 * LIVE_REFRESH_MS);
      expect(refresh).not.toHaveBeenCalled();
    }

    browser.state.busy = false;
    vi.advanceTimersByTime(LIVE_REFRESH_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("повернення у вкладку оновлює одразу, а не на наступному такті", () => {
    const refresh = vi.fn();
    const browser = fakeBrowser();
    startLiveRefresh(refresh, browser.env);

    browser.state.visible = false;
    vi.advanceTimersByTime(4_000);
    browser.state.visible = true;
    browser.comeBack();

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("focus і visibilitychange поспіль дають одне оновлення: не частіше ніж раз на 2 с", () => {
    const refresh = vi.fn();
    const browser = fakeBrowser();
    startLiveRefresh(refresh, browser.env);

    vi.advanceTimersByTime(LIVE_REFRESH_MS - 1_000);
    browser.comeBack();
    browser.comeBack();
    expect(refresh).toHaveBeenCalledTimes(1);

    // Плановий такт через 1 с після повернення не дублює оновлення.
    vi.advanceTimersByTime(1_000);
    expect(refresh).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(LIVE_REFRESH_GAP_MS - 1_000);
    browser.comeBack();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("повернення в приховану вкладку, без мережі чи під час введення нічого не робить", () => {
    const refresh = vi.fn();
    const browser = fakeBrowser();
    startLiveRefresh(refresh, browser.env);
    vi.advanceTimersByTime(5_000);

    browser.state.visible = false;
    browser.comeBack();
    browser.state.visible = true;
    browser.state.online = false;
    browser.comeBack();
    browser.state.online = true;
    browser.state.busy = true;
    browser.comeBack();

    expect(refresh).not.toHaveBeenCalled();
  });

  it("жодне посилання застосунку не робить prefetch: інакше кожне оновлення заново підвантажує всі видимі посилання", () => {
    // Заміряно на проді 01.12: з prefetch одне оновлення /clients тягнуло ще 22 запити посилань (ADR 0003).
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? files(path.join(dir, entry.name)) : entry.name.endsWith(".tsx") ? [path.join(dir, entry.name)] : [],
      );
    const withPrefetch = files("src/app").filter((file) =>
      /<Link(?=[\s>])(?!\s+prefetch=\{false\})/.test(readFileSync(file, "utf8")),
    );
    const links = files("src/app").filter((file) => readFileSync(file, "utf8").includes("<Link prefetch={false}"));

    expect(withPrefetch).toEqual([]);
    expect(links.length).toBeGreaterThan(0); // перевірка справді бачить посилання застосунку
  });

  it("зупинка прибирає таймер і підписки: після неї жодних оновлень", () => {
    const refresh = vi.fn();
    const browser = fakeBrowser();
    const stop = startLiveRefresh(refresh, browser.env);
    expect(browser.listeners.size).toBe(1);
    expect(vi.getTimerCount()).toBe(1);

    stop();
    vi.advanceTimersByTime(5 * LIVE_REFRESH_MS);
    browser.comeBack();

    expect(refresh).not.toHaveBeenCalled();
    expect(browser.listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
