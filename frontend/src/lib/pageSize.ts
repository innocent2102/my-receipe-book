'use client';

import { useCallback, useEffect, useState } from 'react';

/** Page sizes offered for the recipe grid; each fills whole rows of 1, 2 or 3 cards. */
export const PAGE_SIZE_OPTIONS = [12, 24, 48, 96] as const;
export const DEFAULT_PAGE_SIZE = PAGE_SIZE_OPTIONS[0];

const STORAGE_KEY = 'recipe-book.recipesPerPage';

function isPageSize(value: number): boolean {
  return (PAGE_SIZE_OPTIONS as readonly number[]).includes(value);
}

export function readPageSize(): number {
  if (typeof window === 'undefined') return DEFAULT_PAGE_SIZE;
  try {
    const stored = Number(window.localStorage.getItem(STORAGE_KEY));
    return isPageSize(stored) ? stored : DEFAULT_PAGE_SIZE;
  } catch {
    return DEFAULT_PAGE_SIZE;
  }
}

/**
 * The number of recipes per page, remembered on this device. Starts at the default and
 * picks up the stored choice after mount so server and client render the same markup.
 */
export function usePageSize(): [number, (size: number) => void] {
  const [pageSize, setPageSizeState] = useState<number>(DEFAULT_PAGE_SIZE);

  useEffect(() => {
    setPageSizeState(readPageSize());
  }, []);

  const setPageSize = useCallback((size: number) => {
    if (!isPageSize(size)) return;
    setPageSizeState(size);
    try {
      window.localStorage.setItem(STORAGE_KEY, String(size));
    } catch {
      // Storage disabled — the choice just lasts until the page is reloaded.
    }
  }, []);

  return [pageSize, setPageSize];
}
