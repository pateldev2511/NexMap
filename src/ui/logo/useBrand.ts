import { useMemo, useState } from 'react';
import { readPref, writePref } from '@/lib/prefs';
import type { Brand } from '@/model/logo';
import { usePictureState } from '@/pictures/shown';
import { useProjectStore } from '@/store/projectStore';

/** `raw` with only those of its pictures that were checked and found sound. */
export function useSoundBrand(raw: Brand | null): Brand | null {
  const light = usePictureState(raw?.light) === 'sound';
  const dark = usePictureState(raw?.dark) === 'sound';
  return useMemo(() => {
    if (!raw || (light && dark)) return raw;
    const sound: Brand = { ...(light ? { light: raw.light } : {}), ...(dark ? { dark: raw.dark } : {}), organisation: raw.organisation };
    return sound.light || sound.dark || sound.organisation ? sound : null;
  }, [raw, light, dark]);
}

/** The open project's logo and organisation, or null. Pictures come along once they are checked. */
export const useBrand = (): Brand | null => useSoundBrand(useProjectStore((s) => s.brand()));

const KEY = 'nexmap.exportLogo';

/** The "Logo" switch of an export: on until somebody turns it off, and remembered in this browser. */
export function useLogoSwitch(): { brand: Brand | null; on: boolean; setOn: (on: boolean) => void } {
  const brand = useBrand();
  const [on, set] = useState(() => readPref(KEY) !== 'off');
  return {
    brand,
    on,
    setOn(next) {
      set(next);
      writePref(KEY, next ? 'on' : 'off');
    },
  };
}
