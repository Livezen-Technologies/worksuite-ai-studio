import { useCallback, useEffect, useState } from 'react';

export type Theme = 'light' | 'dark' | 'system';
/** The WorkSuite UI theme key, shared with the kit's theme menu (AI Studio used 'aistudio.theme' before 0.3.0). */
const KEY = 'ws-theme';
const OLD_KEY = 'aistudio.theme';

function apply(t: Theme) {
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(() => {
    try { return (localStorage.getItem(KEY) as Theme) || (localStorage.getItem(OLD_KEY) as Theme) || 'system'; } catch { return 'system'; }
  });
  useEffect(() => {
    apply(theme);
    if (theme !== 'system') return;
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const on = () => apply('system');
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [theme]);
  const setTheme = useCallback((t: Theme) => {
    try { localStorage.setItem(KEY, t); } catch { /* ignore */ }
    setThemeState(t);
  }, []);
  return { theme, setTheme };
}
