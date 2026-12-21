import type { UserIdentity } from '../../auth/application/authentication.js';
import type { ImageAsset, LessonImageStorage } from './lesson-images.js';
import { LessonError } from './lessons.js';
import { ScheduleError } from './schedule.js';
import type { SessionVersion } from './session-versions.js';

export interface ClassroomAnswer {
  inputId: string;
  label: string;
  revision: number;
  text: string | null;
  choices: { id: string; label: string }[];
  correctness: boolean | null;
}

export interface ClassroomItem {
  id: string;
  position: number;
  kind: string;
  active: boolean;
  text: string | null;
  link: string | null;
  hasImage: boolean;
  task: {
    title: string;
    prompt: string;
    passage: string | null;
    format: string;
    questionSet?: boolean;
    inputs: {
      id: string;
      label: string;
      kind: string;
      position: number;
      marker?: { x: number; y: number };
      choices: { id: string; label: string }[];
    }[];
  } | null;
  answers: ClassroomAnswer[];
  tutorAnswerKey?: ClassroomItem['automaticFeedback'];
  automaticFeedback?: { inputId: string; solutions: string[]; correctChoiceIds?: string[] }[];
  feedback: { id: string; inputId: string; revision: number; comment: string }[];
}

export interface ClassroomQueueItem {
  id: string;
  title: string;
  kind: string;
  active: boolean;
  revealed: boolean;
}

export interface ClassroomSnapshot {
  id: string;
  state: SessionVersion['state'];
  version:
    | (Omit<NonNullable<SessionVersion['version']>, 'activityCount'> & {
        activityCount: number | null;
      })
    | null;
  title: string;
  participantName: string;
  scheduledStart: string;
  durationMinutes: number;
  items: ClassroomItem[];
  activationRevision: number;
  queue?: ClassroomQueueItem[];
  studentPresence?: 'connected' | 'disconnected';
  taskProgress?: { itemId: string; answered: number; required: number; percent: number };
}

export interface ClassroomStateRepository {
  snapshot(
    actor: UserIdentity,
    id: string
  ): Promise<(ClassroomSnapshot & { connected: boolean }) | undefined>;
  image(actor: UserIdentity, id: string, itemId: string): Promise<ImageAsset | undefined>;
}

export class ClassroomState {
  constructor(
    private readonly repository: ClassroomStateRepository,
    private readonly storage: LessonImageStorage,
    private readonly now = () => Date.now()
  ) {}

  async read(actor: UserIdentity, id: string): Promise<ClassroomSnapshot> {
    const snapshot = await this.repository.snapshot(actor, id);
    if (!snapshot) throw new ScheduleError('schedule_missing');
    const { connected, ...state } = snapshot;
    if ((state.state === 'active' || state.state === 'scheduled') && !connected) {
      throw new ScheduleError('schedule_closed');
    }
    if (actor.role === 'STUDENT') {
      if (state.state === 'scheduled' && Date.parse(state.scheduledStart) > this.now()) {
        throw new ScheduleError('schedule_early');
      }
    }
    if (actor.role === 'STUDENT') {
      delete state.queue;
      for (const item of state.items) delete item.tutorAnswerKey;
    }
    return state;
  }

  async image(actor: UserIdentity, id: string, itemId: string) {
    const asset = await this.repository.image(actor, id, itemId);
    if (!asset) throw new LessonError('not_found');
    const stream = await this.storage.get(asset.objectKey);
    if (!stream) throw new LessonError('not_found');
    return { mediaType: asset.mediaType, stream };
  }
}
