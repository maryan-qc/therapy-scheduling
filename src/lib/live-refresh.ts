// Живе оновлення сторінок після входу (ADR 0003): сторінка сама перечитує дані з сервера — кожні 10 с, поки вкладку
// видно, і одразу, щойно людина повертається у вкладку чи вікно або знову з'являється мережа. Ті самі серверні запити
// й той самий RLS, що й при ручному оновленні: нових з'єднань, каналів і змін у базі немає. Часові переходи статусів
// (Held → Expired, Free → Past) теж з'являються самі, хоча подій у базі для них немає.
// Не перечитуємо, поки людина вводить дані (фокус у полі чи списку) або дія форми ще виконується (aria-busy): введене не
// зникає, відкритий список не закривається, результат дії не губиться. Без мережі — теж ні: невдалий запит оновлення
// Next.js завершує повним перезавантаженням сторінки.
// Модуль без DOM: середовище браузера передає компонент LiveRefresh, тож тести підставляють власне без моків модулів.

/** Як часто видима сторінка перечитує дані. */
export const LIVE_REFRESH_MS = 10_000;

/** Найменша пауза між двома оновленнями: focus і visibilitychange зазвичай приходять разом. */
export const LIVE_REFRESH_GAP_MS = 2_000;

export interface LiveRefreshEnv {
  /** Вкладку видно (document.visibilityState === "visible"). */
  isVisible: () => boolean;
  /** Мережа є (navigator.onLine). */
  isOnline: () => boolean;
  /** Людина вводить дані або дія форми ще виконується. */
  isBusy: () => boolean;
  /** Підписка на повернення у вкладку чи вікно та на появу мережі; повертає відписку. */
  onReturn: (listener: () => void) => () => void;
  now: () => number;
}

/** Запускає живе оновлення; повертає зупинку (для useEffect). Одразу після запуску не оновлює: дані щойно прочитано. */
export function startLiveRefresh(
  refresh: () => void,
  env: LiveRefreshEnv,
  intervalMs: number = LIVE_REFRESH_MS,
): () => void {
  let last = env.now();
  const refreshIfIdle = () => {
    const now = env.now();
    if (now - last < LIVE_REFRESH_GAP_MS || !env.isVisible() || !env.isOnline() || env.isBusy()) return;
    last = now;
    refresh();
  };
  const timer = setInterval(refreshIfIdle, intervalMs);
  const unsubscribe = env.onReturn(refreshIfIdle);
  return () => {
    clearInterval(timer);
    unsubscribe();
  };
}
