import type { ClassroomSnapshot } from '../../src/features/classroom/classroom-api';

export function classroomSnapshot(
  state: Pick<ClassroomSnapshot, 'id'> & Partial<ClassroomSnapshot>
): ClassroomSnapshot {
  return {
    state: 'scheduled',
    title: state.version?.title ?? 'Conversation',
    participantName: 'Elena Martin',
    scheduledStart: '2025-11-27T14:00:00.000Z',
    durationMinutes: 45,
    version: null,
    items: [],
    activationRevision: 0,
    ...state,
  };
}
