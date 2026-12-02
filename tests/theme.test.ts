// Перемикач теми (src/lib/theme.ts, src/app/_components/theme-toggle.tsx, ADR 0005): що зберігає cookie, який атрибут
// отримує <html>, і що вибрана в шапці темна тема — ті самі токени, що й системна темна (два блоки в globals.css).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { readTheme, themeAttribute, themeCookie, THEME_CHOICES } from "@/lib/theme";

vi.mock("next/navigation", () => ({ redirect: vi.fn(), useRouter: () => ({ refresh: vi.fn() }) }));

const { Nav } = await import("@/app/_components/nav");

/** Оголошення CSS-блоку, що починається з `selector {`, як { властивість: значення }. */
function declarations(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  return Object.fromEntries(
    body
      .split(";")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => [line.slice(0, line.indexOf(":")).trim(), line.slice(line.indexOf(":") + 1).trim()]),
  );
}

describe("вибір теми", () => {
  it("з cookie чи атрибута приймаємо лише light і dark; решта — System", () => {
    expect(readTheme("light")).toBe("light");
    expect(readTheme("dark")).toBe("dark");
    for (const value of ["system", "", "Dark", "blue", undefined, null]) expect(readTheme(value)).toBe("system");
  });

  it("System — без атрибута data-theme (діє prefers-color-scheme); Light і Dark — атрибут з тим самим словом", () => {
    expect(themeAttribute("system")).toBeUndefined();
    expect(themeAttribute("light")).toBe("light");
    expect(themeAttribute("dark")).toBe("dark");
  });

  it("cookie зберігає Light чи Dark на рік для всього сайту, а System прибирає cookie", () => {
    expect(themeCookie("dark")).toBe("theme=dark; Path=/; Max-Age=31536000; SameSite=Lax");
    expect(themeCookie("light")).toBe("theme=light; Path=/; Max-Age=31536000; SameSite=Lax");
    expect(themeCookie("system")).toBe("theme=; Path=/; Max-Age=0; SameSite=Lax");
  });
});

describe("токени темної теми", () => {
  const css = readFileSync("src/app/globals.css", "utf8");

  it("вибрана в шапці темна тема — ті самі значення, що й системна темна", () => {
    const system = declarations(css, ':root:not([data-theme="light"])');
    const chosen = declarations(css, ':root[data-theme="dark"]');

    expect(chosen).toEqual(system);
    expect(Object.keys(system).length).toBeGreaterThan(30);
  });

  it("кожен токен світлої теми, крім радіуса, має темну пару", () => {
    const light = Object.keys(declarations(css, ":root")).filter((name) => name !== "--radius");
    const dark = declarations(css, ':root[data-theme="dark"]');

    expect(light.filter((name) => !(name in dark))).toEqual([]);
  });
});

describe("перемикач у шапці", () => {
  it("кожна сторінка з шапкою має підписаний вибір теми System / Light / Dark; на сервері — System", () => {
    const html = renderToStaticMarkup(createElement(Nav, { email: "user@example.test", role: "scheduler" }));

    expect(html).toMatch(/<label[^>]*for="theme"[^>]*>Theme<\/label>/);
    expect(html).toContain('id="theme"');
    for (const choice of THEME_CHOICES) expect(html).toContain(`value="${choice}"`);
    expect(html).toMatch(/<option[^>]*value="system"[^>]*selected=""[^>]*>System<\/option>/);
  });
});
