import type { UserIdentity } from '../../auth/application/authentication.js';
import { requireTutor } from './lessons.js';

export interface ActivationSelection {
  lessonItemId: string;
  expectedRevision: number;
}

export interface ClassroomActivationRepository {
  activate(tutorId: string, sessionId: string, selection: ActivationSelection): Promise<number>;
  canSubscribe(actor: UserIdentity, sessionId: string): Promise<boolean>;
}

export class ClassroomActivation {
  constructor(private readonly repository: ClassroomActivationRepository) {}

  async select(actor: UserIdentity, id: string, selection: ActivationSelection) {
    const activationRevision = await this.repository.activate(requireTutor(actor), id, selection);
    return { activationRevision };
  }

  canSubscribe(actor: UserIdentity, id: string) {
    return this.repository.canSubscribe(actor, id);
  }
}
