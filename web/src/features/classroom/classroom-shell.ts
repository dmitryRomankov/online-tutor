'use client';

import { createContext, useContext, useEffect } from 'react';

export const ClassroomShellContext = createContext<{
  setActive: (active: boolean) => void;
  setUnsaved: (unsaved: boolean) => void;
} | null>(null);

export function useClassroomShell(active: boolean) {
  const setActive = useContext(ClassroomShellContext)?.setActive;
  useEffect(() => {
    setActive?.(active);
    return () => setActive?.(false);
  }, [active, setActive]);
}

export function useClassroomUnsaved(unsaved: boolean) {
  const setUnsaved = useContext(ClassroomShellContext)?.setUnsaved;
  useEffect(() => {
    setUnsaved?.(unsaved);
    return () => setUnsaved?.(false);
  }, [unsaved, setUnsaved]);
}
