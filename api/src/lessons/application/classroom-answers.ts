import type { AnswerValue } from '../../tasks/application/answer-value.js';
import type { UserIdentity } from '../../auth/application/authentication.js';
import { LessonError } from './lessons.js';

export interface AnswerTarget {
  sessionId: string;
  itemId: string;
  inputId: string;
}

export interface AnswerEdit {
  clientEventId: string;
  expectedRevision: number;
  activationRevision: number;
  value: AnswerValue;
}

export interface AnswerReceipt {
  clientEventId: string;
  revision: number;
  value: AnswerValue;
}

export interface ClassroomAnswerRepository {
  save(studentId: string, target: AnswerTarget, edit: AnswerEdit): Promise<AnswerReceipt>;
}

export class ClassroomAnswers {
  constructor(private readonly repository: ClassroomAnswerRepository) {}

  save(actor: UserIdentity, target: AnswerTarget, edit: AnswerEdit) {
    if (actor.role !== 'STUDENT') throw new LessonError('answer_forbidden');
    return this.repository.save(actor.id, target, edit);
  }
}
