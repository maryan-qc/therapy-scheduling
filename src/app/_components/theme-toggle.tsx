"use client";

import { useSyncExternalStore } from "react";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { readTheme, THEME_CHOICES, THEME_LABEL, themeAttribute, themeCookie, type ThemeChoice } from "@/lib/theme";

const CHANGED = "themechange";

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  return () => window.removeEventListener(CHANGED, onChange);
}

/** Поточний вибір — з атрибута <html>, який поставив сервер із cookie (або цей перемикач). */
const current = (): ThemeChoice => readTheme(document.documentElement.dataset.theme);
const onServer = (): ThemeChoice => "system";

function choose(choice: ThemeChoice) {
  document.cookie = themeCookie(choice);
  const attribute = themeAttribute(choice);
  if (attribute) document.documentElement.dataset.theme = attribute;
  else delete document.documentElement.dataset.theme;
  window.dispatchEvent(new Event(CHANGED));
}

/**
 * Перемикач теми в шапці (ADR 0005): System / Light / Dark. Рідний select з видимим підписом «Theme» (DESIGN.md,
 * розділ 5). Тема змінюється одразу, без перезавантаження; вибір зберігає cookie.
 */
export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, current, onServer);
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor="theme" className="text-muted-foreground">
        Theme
      </Label>
      <NativeSelect id="theme" size="sm" value={theme} onChange={(event) => choose(readTheme(event.target.value))}>
        {THEME_CHOICES.map((choice) => (
          <NativeSelectOption key={choice} value={choice}>
            {THEME_LABEL[choice]}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
}
