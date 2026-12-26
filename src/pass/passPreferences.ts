import { useState } from 'react';

type Preferences = { layout: 'stacks' | 'cards'; compact: boolean };

function read(key: string, demo: boolean): Preferences {
  let saved: Partial<Preferences> | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    // A blocked or malformed preference must never block the Pass.
  }
  const preview = demo ? new URLSearchParams(location.search).get('layout') : null;
  const layout = preview === 'cards' || preview === 'stacks' ? preview : saved?.layout;
  return { layout: layout === 'cards' ? 'cards' : 'stacks', compact: saved?.compact === true };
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
    if (demo && patch.layout) {
      const url = new URL(location.href);
      if (url.searchParams.has('layout')) {
        url.searchParams.set('layout', patch.layout);
        history.replaceState(history.state, '', url);
      }
    }
  }
  return { ...preferences, change };
}
