import { Controller, Get, Header, Param, ParseUUIDPipe, Req, StreamableFile } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiProperty,
  ApiPropertyOptional,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Readable } from 'node:stream';
import type { AuthenticatedRequest } from '../../auth/http/auth.guard.js';
import { apiError, invalidSession } from '../../docs/error-response.js';
import { ClassroomState } from '../application/classroom-state.js';

class SavedChoice {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() label!: string;
}

class SavedAnswer {
  @ApiProperty({ format: 'uuid' }) inputId!: string;
  @ApiProperty() label!: string;
  @ApiProperty() revision!: number;
  @ApiProperty({ type: String, nullable: true }) text!: string | null;
  @ApiProperty({ type: [SavedChoice] }) choices!: SavedChoice[];
  @ApiProperty({ type: Boolean, nullable: true }) correctness!: boolean | null;
}

class ReleasedComment {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) inputId!: string;
  @ApiProperty() revision!: number;
  @ApiProperty() comment!: string;
}

class RevealedInput {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() label!: string;
  @ApiProperty() kind!: string;
  @ApiProperty() position!: number;
  @ApiPropertyOptional({
    type: 'object',
    properties: {
      x: { type: 'number', minimum: 0, maximum: 100 },
      y: { type: 'number', minimum: 0, maximum: 100 },
    },
  })
  marker?: { x: number; y: number };
  @ApiProperty({ type: [SavedChoice] }) choices!: SavedChoice[];
}

class RevealedTask {
  @ApiPropertyOptional() questionSet?: boolean;
  @ApiProperty() format!: string;
  @ApiProperty({ type: [RevealedInput] }) inputs!: RevealedInput[];
  @ApiProperty() title!: string;
  @ApiProperty() prompt!: string;
  @ApiProperty({ type: String, nullable: true }) passage!: string | null;
}

class ReleasedSolution {
  @ApiProperty({ format: 'uuid' }) inputId!: string;
  @ApiProperty({ type: [String] }) solutions!: string[];
  @ApiPropertyOptional({ type: [String] }) correctChoiceIds?: string[];
}

class RevealedItem {
  @ApiPropertyOptional({ type: [ReleasedSolution], description: 'Visible only to the owning tutor for the active task.' })
  tutorAnswerKey?: ReleasedSolution[];
  @ApiPropertyOptional({
    type: [ReleasedSolution],
    description: 'Present only after automatic release.',
  })
  automaticFeedback?: ReleasedSolution[];
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() position!: number;
  @ApiProperty() kind!: string;
  @ApiProperty() active!: boolean;
  @ApiProperty({ type: String, nullable: true }) text!: string | null;
  @ApiProperty({ type: String, nullable: true }) link!: string | null;
  @ApiProperty() hasImage!: boolean;
  @ApiProperty({ type: RevealedTask, nullable: true }) task!: RevealedTask | null;
  @ApiProperty({ type: [SavedAnswer] }) answers!: SavedAnswer[];
  @ApiProperty({ type: [ReleasedComment] }) feedback!: ReleasedComment[];
}

class ClassroomVersion {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() title!: string;
  @ApiProperty() number!: number;
  @ApiProperty({ type: Number, nullable: true, description: 'Only visible to the tutor.' })
  activityCount!: number | null;
}

class TutorQueueItem {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() title!: string;
  @ApiProperty() kind!: string;
  @ApiProperty() active!: boolean;
  @ApiProperty() revealed!: boolean;
}

class TaskProgressResponse {
  @ApiProperty({ format: 'uuid' }) itemId!: string;
  @ApiProperty({ minimum: 0 }) answered!: number;
  @ApiProperty({ minimum: 1 }) required!: number;
  @ApiProperty({ minimum: 0, maximum: 100 }) percent!: number;
}

class ClassroomStateResponse {
  @ApiPropertyOptional({
    enum: ['connected', 'disconnected'],
    description: 'Active classroom, owning tutor only.',
  })
  studentPresence?: 'connected' | 'disconnected';
  @ApiPropertyOptional({
    type: TaskProgressResponse,
    description: 'Current task, owning tutor only.',
  })
  taskProgress?: TaskProgressResponse;
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ['scheduled', 'active', 'ended', 'cancelled'] }) state!: string;
  @ApiProperty() title!: string;
  @ApiProperty() participantName!: string;
  @ApiProperty({ format: 'date-time' }) scheduledStart!: string;
  @ApiProperty() durationMinutes!: number;
  @ApiProperty({ type: ClassroomVersion, nullable: true }) version!: ClassroomVersion | null;
  @ApiProperty({ type: [RevealedItem] }) items!: RevealedItem[];
  @ApiProperty({ type: 'integer', minimum: 0 }) activationRevision!: number;
  @ApiPropertyOptional({
    type: [TutorQueueItem],
    description: 'Only sent to the tutor for active sessions.',
  })
  queue?: TutorQueueItem[];
}

@ApiTags('Classroom state')
@ApiCookieAuth()
@apiError(401, 'Sign in required.', invalidSession)
@apiError(503, 'Classroom temporarily unavailable.', {
  code: 'schedule_unavailable',
  message: 'Scheduling is temporarily unavailable. Try again.',
})
@Controller('sessions/:id/classroom-state')
export class ClassroomStateController {
  constructor(private readonly classroom: ClassroomState) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiResponse({
    status: 200,
    type: ClassroomStateResponse,
    description:
      'Authorized classroom snapshot. Completed records contain revealed work and released feedback. Cancelled records contain session metadata.',
  })
  @apiError(404, 'Classroom unavailable.', {
    code: 'schedule_missing',
    message: 'Booking, student connection, or lesson unavailable.',
  })
  @apiError(
    409,
    'Classroom entry is early or closed.',
    {
      code: 'schedule_early',
      message: 'Join opens when your tutor starts the lesson or when the scheduled time arrives.',
    },
    { code: 'schedule_closed', message: 'This session is closed for entry.' }
  )
  snapshot(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.classroom.read(request.user, id);
  }

  @Get('items/:itemId/image')
  @Header('Cache-Control', 'private, no-store')
  @ApiResponse({
    status: 200,
    content: Object.fromEntries(
      ['image/png', 'image/jpeg', 'image/webp'].map((type) => [
        type,
        { schema: { type: 'string', format: 'binary' } },
      ])
    ),
  })
  @apiError(404, 'Image unavailable.', { code: 'not_found', message: 'Lesson content not found.' })
  async image(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string
  ) {
    const { mediaType, stream } = await this.classroom.image(request.user, id, itemId);
    return new StreamableFile(Readable.from(stream), { type: mediaType });
  }
}
