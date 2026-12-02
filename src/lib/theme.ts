// Тема інтерфейсу (ADR 0005): System — за налаштуванням системи (prefers-color-scheme), Light чи Dark — вибір людини в
// шапці. Вибір живе в cookie, тож сервер одразу ставить data-theme на <html>: без спалаху світлої теми під час
// завантаження, і живе оновлення сторінок (router.refresh) не скидає вибір.

export const THEME_COOKIE = "theme";
export const THEME_CHOICES = ["system", "light", "dark"] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];

export const THEME_LABEL: Record<ThemeChoice, string> = { system: "System", light: "Light", dark: "Dark" };

/** Значення з cookie чи атрибута → вибір; усе невідоме — System. */
export function readTheme(value: string | null | undefined): ThemeChoice {
  return value === "light" || value === "dark" ? value : "system";
}

/** Атрибут data-theme для <html>: для System атрибута немає — тоді діє prefers-color-scheme. */
export function themeAttribute(choice: ThemeChoice): "light" | "dark" | undefined {
  return choice === "system" ? undefined : choice;
}

/** Рядок для document.cookie: вибір на рік; System — cookie прибираємо. */
export function themeCookie(choice: ThemeChoice): string {
  return choice === "system"
    ? `${THEME_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`
    : `${THEME_COOKIE}=${choice}; Path=/; Max-Age=31536000; SameSite=Lax`;
}
