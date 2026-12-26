import { useState } from 'react';

export const themes = ['paper', 'sage', 'sky', 'night'] as const;
type Theme = (typeof themes)[number];
type Preferences = { layout: 'stacks' | 'cards'; compact: boolean; theme: Theme };

function read(key: string, demo: boolean): Preferences {
  let saved: Partial<Preferences> | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    // A blocked or malformed preference must never block the Pass.
  }
  const params = demo ? new URLSearchParams(location.search) : null;
  const preview = params?.get('layout');
  const layout = preview === 'cards' || preview === 'stacks' ? preview : saved?.layout;
  const theme =
    themes.find((name) => name === params?.get('theme')) ??
    themes.find((name) => name === saved?.theme) ??
    (demo ? 'paper' : 'night');
  return {
    layout: layout === 'cards' ? 'cards' : 'stacks',
    compact: saved?.compact === true,
    theme,
  };
}

export function usePassPreferences(device: string | undefined, demo: boolean) {
  const key = demo ? 'kd.pass.demo' : 'kd.pass.display.' + device;
  const [preferences, setPreferences] = useState(() => read(key, demo));
  function change(patch: Partial<Preferences>) {
    const next = { ...preferences, ...patch };
    setPreferences(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Keep this session usable without persistent storage.
    }
    if (demo) {
      const url = new URL(location.href);
      for (const field of ['layout', 'theme'] as const) {
        if (patch[field] && url.searchParams.has(field)) {
          url.searchParams.set(field, next[field]);
        }
      }
      if (url.href !== location.href) {
        history.replaceState(history.state, '', url);
      }
    }
  }
  return { ...preferences, change };
}
