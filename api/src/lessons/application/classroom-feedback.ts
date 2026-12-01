import type { UserIdentity } from '../../auth/application/authentication.js';
import { requireTutor } from './lessons.js';

export interface FeedbackTarget {
  sessionId: string;
  itemId: string;
  activationRevision: number;
}

export interface WrittenFeedback {
  id: string;
  inputId: string;
  reviewedRevision: number;
  comment: string;
}

export interface ClassroomFeedbackRepository {
  release(tutorId: string, target: FeedbackTarget): Promise<void>;
  publish(tutorId: string, target: FeedbackTarget, feedback: WrittenFeedback): Promise<void>;
}

export class ClassroomFeedback {
  constructor(private readonly repository: ClassroomFeedbackRepository) {}

  release(actor: UserIdentity, target: FeedbackTarget) {
    return this.repository.release(requireTutor(actor), target);
  }

  publish(actor: UserIdentity, target: FeedbackTarget, feedback: WrittenFeedback) {
    return this.repository.publish(requireTutor(actor), target, feedback);
  }
}
