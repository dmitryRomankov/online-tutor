'use client';

import { useEffect, useRef } from 'react';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { toast, Toaster } from '@/components/ui/toast';
import type { ClassroomSnapshot } from './classroom-api';

type Presence = NonNullable<ClassroomSnapshot['studentPresence']>;

const connectionBadge = {
  connected: { label: 'Online', variant: 'connected' },
  disconnected: { label: 'Offline', variant: 'secondary' },
  unavailable: { label: 'Connection status unavailable', variant: 'outline' },
} as const;

export function TutorStudentPresence({ name, presence }: { name: string; presence?: Presence }) {
  const lastPresence = useRef(presence);

  useEffect(() => {
    if (!presence) return;
    if (lastPresence.current === 'disconnected' && presence === 'connected') {
      toast.add({ title: 'Student connected' });
    }
    lastPresence.current = presence;
  }, [presence]);
  const { label, variant } = connectionBadge[presence ?? 'unavailable'];

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="wrap-anywhere font-semibold">{name}</span>
      <Badge variant={variant} aria-label={`Student connection: ${label}`}>
        {label}
      </Badge>
      <Toaster />
    </div>
  );
}

export function TutorTaskProgress({
  progress,
  stale,
}: {
  progress: NonNullable<ClassroomSnapshot['taskProgress']>;
  stale: boolean;
}) {
  const { answered, required, percent } = progress;
  const summary = `${answered} of ${required} answered (${percent}%)`;
  return (
    <div className="space-y-2 rounded-lg border border-input p-3">
      <p className="text-sm font-semibold">{summary}</p>
      <Progress
        aria-label="Active task progress"
        getValueLabel={() => summary}
        max={required}
        value={answered}
      />
      {stale && <p className="text-sm text-muted-foreground">Showing last confirmed progress.</p>}
    </div>
  );
}
