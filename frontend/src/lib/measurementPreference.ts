'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { DISPLAY_SYSTEMS, type DisplaySystem } from './measurement';

const STORAGE_KEY = 'recipe-book.measurementSystem';
const CHANGE_EVENT = 'recipe-book:measurement-system';
export const DEFAULT_DISPLAY_SYSTEM: DisplaySystem = 'original';

/** Used when storage is unavailable, so the choice still lasts until reload. */
let memoryValue: DisplaySystem | null = null;

function isDisplaySystem(value: unknown): value is DisplaySystem {
  return typeof value === 'string' && (DISPLAY_SYSTEMS as readonly string[]).includes(value);
}

export function readDisplaySystem(): DisplaySystem {
  if (typeof window === 'undefined') return DEFAULT_DISPLAY_SYSTEM;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isDisplaySystem(stored) ? stored : DEFAULT_DISPLAY_SYSTEM;
  } catch {
    return memoryValue ?? DEFAULT_DISPLAY_SYSTEM;
  }
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * The measurement system ingredient amounts are shown in, remembered on this device and
 * shared by every component (recipe view, print copy, settings) and open tab.
 */
export function useDisplaySystem(): [DisplaySystem, (system: DisplaySystem) => void] {
  const system = useSyncExternalStore(subscribe, readDisplaySystem, () => DEFAULT_DISPLAY_SYSTEM);

  const setSystem = useCallback((next: DisplaySystem) => {
    if (!isDisplaySystem(next)) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      memoryValue = next;
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  return [system, setSystem];
}
