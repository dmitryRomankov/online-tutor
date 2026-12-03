'use client';

import { useSyncExternalStore } from 'react';

const mobileQuery = '(max-width: 767px)';

function subscribe(onChange: () => void) {
  const media = window.matchMedia?.(mobileQuery);
  media?.addEventListener('change', onChange);
  return () => media?.removeEventListener('change', onChange);
}

function getSnapshot() {
  return window.matchMedia?.(mobileQuery)?.matches ?? false;
}

function getServerSnapshot() {
  return false;
}

export function useIsMobile() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
