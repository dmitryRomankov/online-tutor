import { Catch, Module } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import type { Response } from 'express';
import { Pool } from 'pg';
import { ClassroomActivation } from './application/classroom-activation.js';
import { PostgresClassroomActivation } from './infrastructure/postgres-classroom-activation.js';
import { ClassroomActivationController } from './http/classroom-activation.controller.js';
import { ClassroomFeedback } from './application/classroom-feedback.js';
import { ClassroomFeedbackController } from './http/classroom-feedback.controller.js';
import { PostgresClassroomFeedback } from './infrastructure/postgres-classroom-feedback.js';
import { ClassroomAnswers } from './application/classroom-answers.js';
import { ClassroomAnswersController } from './http/classroom-answers.controller.js';
import { PostgresClassroomAnswers } from './infrastructure/postgres-classroom-answers.js';
import { ClassroomPresence } from './application/classroom-presence.js';
import { PostgresClassroomPresence } from './infrastructure/postgres-classroom-presence.js';
import { ClassroomState } from './application/classroom-state.js';
import { ClassroomStateController } from './http/classroom-state.controller.js';
import { PostgresClassroomState } from './infrastructure/postgres-classroom-state.js';
import { MediaRooms, SessionMedia } from './application/session-media.js';
import { SessionMediaController } from './http/session-media.controller.js';
import { LiveKitMediaRooms } from './infrastructure/livekit-media-rooms.js';
import { PostgresSessionMedia } from './infrastructure/postgres-session-media.js';
import { Schedule } from './application/schedule.js';
import { ScheduleController, ScheduleErrorFilter } from './http/schedule.controller.js';
import { PostgresSchedule } from './infrastructure/postgres-schedule.js';
import { LessonImages, LessonImageStorage } from './application/lesson-images.js';
import { LessonError, Lessons } from './application/lessons.js';
import { SessionVersions } from './application/session-versions.js';
import { SessionVersionsController } from './http/session-versions.controller.js';
import { LessonsController } from './http/lessons.controller.js';
import { PostgresLessons } from './infrastructure/postgres-lessons.js';
import { LessonImageInspector, VercelLessonImages } from './infrastructure/vercel-lesson-images.js';

const errors = {
  forbidden: [403, 'Only tutors can manage lessons.'],
  invalid_answer: [400, 'Enter a valid answer for this field.'],
  answer_forbidden: [403, 'Only the student can save a live answer.'],
  answer_conflict: [409, 'A newer answer was saved. Review it before overwriting.'],
  answer_event_conflict: [409, 'This save ID was already used for another edit.'],
  answer_inactive: [409, 'This activity is no longer open for the requested edit.'],
  invalid_lesson: [400, 'Check the title, blocks, and access to attached content.'],
  invalid_image: [400, 'Upload a valid PNG, JPEG or WebP image up to 2 MB.'],
  image_too_large: [413, 'Upload an image up to 2 MB.'],
  not_found: [404, 'Lesson content not found.'],
  version_conflict: [409, 'A newer version of this lesson was saved.'],
  task_version_conflict: [409, 'An attached task changed. Review the latest version.'],
  session_conflict: [409, 'This session cannot be started.'],
  classroom_inactive: [
    409,
    'Start the lesson before revealing an item. Only active lessons allow switches.',
  ],
  invalid_feedback: [400, 'Check the feedback details and try again.'],
  feedback_inactive: [409, 'This activity is no longer open for feedback.'],
  feedback_conflict: [409, 'This feedback ID was already used.'],
  activation_conflict: [409, 'The active item changed. Review the current selection.'],
  session_end_conflict: [409, 'Only an active lesson can be ended.'],
  unavailable: [503, 'Lesson storage is temporarily unavailable.'],
} as const;

@Catch(LessonError)
class LessonErrorFilter implements ExceptionFilter<LessonError> {
  catch(error: LessonError, host: ArgumentsHost) {
    const [statusCode, message] = errors[error.code];
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(statusCode)
      .json({ statusCode, code: error.code, message });
  }
}

class LessonDatabase {
  readonly pool?: Pool;

  constructor(url?: string) {
    if (url) {
      this.pool = new Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 10_000 });
      this.pool.on('error', () => {});
    }
  }

  async onModuleDestroy() {
    await this.pool?.end();
  }
}

@Module({
  exports: [ClassroomActivation, ClassroomPresence, LessonImageStorage],
  controllers: [
    LessonsController,
    SessionVersionsController,
    ScheduleController,
    SessionMediaController,
    ClassroomStateController,
    ClassroomActivationController,
    ClassroomAnswersController,
    ClassroomFeedbackController,
  ],
  providers: [
    {
      provide: LessonDatabase,
      useFactory: (config: ConfigService) => new LessonDatabase(config.get<string>('DATABASE_URL')),
      inject: [ConfigService],
    },
    {
      provide: PostgresLessons,
      useFactory: (database: LessonDatabase) => new PostgresLessons(database.pool),
      inject: [LessonDatabase],
    },
    {
      provide: Schedule,
      useFactory: (database: LessonDatabase) => new Schedule(new PostgresSchedule(database.pool)),
      inject: [LessonDatabase],
    },
    {
      provide: ClassroomActivation,
      useFactory: (database: LessonDatabase) =>
        new ClassroomActivation(new PostgresClassroomActivation(database.pool)),
      inject: [LessonDatabase],
    },
    {
      provide: ClassroomAnswers,
      useFactory: (database: LessonDatabase) =>
        new ClassroomAnswers(new PostgresClassroomAnswers(database.pool)),
      inject: [LessonDatabase],
    },
    {
      provide: ClassroomFeedback,
      useFactory: (database: LessonDatabase) =>
        new ClassroomFeedback(new PostgresClassroomFeedback(database.pool)),
      inject: [LessonDatabase],
    },
    {
      provide: ClassroomPresence,
      useFactory: (database: LessonDatabase) =>
        new ClassroomPresence(new PostgresClassroomPresence(database.pool)),
      inject: [LessonDatabase],
    },
    { provide: LessonImageStorage, useClass: VercelLessonImages },
    {
      provide: ClassroomState,
      useFactory: (database: LessonDatabase, storage: LessonImageStorage) =>
        new ClassroomState(new PostgresClassroomState(database.pool), storage),
      inject: [LessonDatabase, LessonImageStorage],
    },
    {
      provide: Lessons,
      useFactory: (repository: PostgresLessons) => new Lessons(repository),
      inject: [PostgresLessons],
    },
    {
      provide: LessonImages,
      useFactory: (repository: PostgresLessons, storage: LessonImageStorage) =>
        new LessonImages(repository, storage, new LessonImageInspector()),
      inject: [PostgresLessons, LessonImageStorage],
    },
    {
      provide: MediaRooms,
      useFactory: (config: ConfigService) =>
        new LiveKitMediaRooms(
          config.get<string>('LIVEKIT_URL'),
          config.get<string>('LIVEKIT_API_KEY'),
          config.get<string>('LIVEKIT_API_SECRET')
        ),
      inject: [ConfigService],
    },
    {
      provide: SessionMedia,
      useFactory: (database: LessonDatabase, media: MediaRooms) =>
        new SessionMedia(new PostgresSessionMedia(database.pool), media),
      inject: [LessonDatabase, MediaRooms],
    },
    {
      provide: SessionVersions,
      useFactory: (repository: PostgresLessons, media: MediaRooms) =>
        new SessionVersions(repository, media),
      inject: [PostgresLessons, MediaRooms],
    },
    { provide: APP_FILTER, useClass: LessonErrorFilter },
    { provide: APP_FILTER, useClass: ScheduleErrorFilter },
  ],
})
export class LessonsModule {}
