import type { AnswerValue } from '../tasks/application/answer-value.js';
import { Readable } from 'node:stream';
import { LessonImageStorage } from '../lessons/application/lesson-images.js';
import { LessonsModule } from '../lessons/lessons.module.js';
import {
  Body,
  Controller,
  NotFoundException,
  StreamableFile,
  Get,
  Header,
  HttpException,
  HttpCode,
  Put,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBody,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiProperty,
  ApiPropertyOptional,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Pool } from 'pg';
import type { AuthenticatedRequest } from '../auth/http/auth.guard.js';
import { feedbackOutcomes, Homework, HomeworkError } from './homework.js';
import { PostgresHomework } from './postgres-homework.js';

class CreateHomework {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) connectionId!: string;
  @ApiProperty({ minLength: 1, maxLength: 200 }) title!: string;
  @ApiProperty({
    type: 'array',
    items: { type: 'string', format: 'uuid' },
    minItems: 1,
    maxItems: 50,
    uniqueItems: true,
  })
  taskVersionIds!: string[];
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) dueAt!: string | null;
}

class HomeworkSummaryResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) dueAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) submittedAt!: string | null;
  @ApiProperty() submittedLate!: boolean;
  @ApiProperty() participantName!: string;
  @ApiProperty({ enum: ['assigned', 'overdue', 'submitted', 'reviewed', 'returned'] })
  status!: string;
}

class HomeworkTaskResponse {
  @ApiPropertyOptional() questionSet?: boolean;
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) versionId!: string;
  @ApiProperty() title!: string;
  @ApiProperty() prompt!: string;
  @ApiProperty({ type: String, nullable: true }) passage!: string | null;
  @ApiProperty({ type: [String] }) choices!: string[];
  @ApiPropertyOptional() hasImage?: boolean;
}

class HomeworkChoiceResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() label!: string;
}

class HomeworkInputResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) itemId!: string;
  @ApiProperty() kind!: string;
  @ApiProperty() format!: string;
  @ApiProperty() label!: string;
  @ApiProperty() required!: boolean;
  @ApiPropertyOptional({
    type: 'object',
    properties: {
      x: { type: 'number', minimum: 0, maximum: 100 },
      y: { type: 'number', minimum: 0, maximum: 100 },
    },
  })
  marker?: { x: number; y: number };
  @ApiProperty() revision!: number;
  @ApiProperty({
    oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string', format: 'uuid' } }],
    nullable: true,
  })
  value!: AnswerValue;
  @ApiProperty({ type: [HomeworkChoiceResponse] }) choices!: HomeworkChoiceResponse[];
}
class HomeworkWorkResponse {
  @ApiProperty({ format: 'uuid' }) revisionId!: string;
  @ApiProperty() editable!: boolean;
  @ApiProperty({ type: [HomeworkInputResponse] }) inputs!: HomeworkInputResponse[];
}
class SaveHomeworkAnswer {
  @ApiProperty({ format: 'uuid' }) revisionId!: string;
  @ApiProperty({ format: 'uuid' }) clientEventId!: string;
  @ApiProperty({ minimum: 0 }) expectedRevision!: number;
  @ApiProperty({
    oneOf: [
      { type: 'string', maxLength: 5000 },
      { type: 'array', items: { type: 'string', format: 'uuid' } },
    ],
    nullable: true,
  })
  value!: AnswerValue;
}
class HomeworkAnswerReceipt {
  @ApiProperty({ format: 'uuid' }) clientEventId!: string;
  @ApiProperty({ minimum: 1 }) revision!: number;
  @ApiProperty({
    oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string', format: 'uuid' } }],
    nullable: true,
  })
  value!: AnswerValue;
}
class SubmitHomework {
  @ApiProperty({ format: 'uuid' }) revisionId!: string;
  @ApiProperty({
    type: 'array',
    items: { type: 'integer', minimum: 0 },
    minItems: 1,
    maxItems: 2500,
  })
  expectedRevisions!: number[];
}

class SaveHomeworkReview {
  @ApiProperty({ format: 'uuid' }) revisionId!: string;
  @ApiProperty({ minimum: 1 }) expectedRevision!: number;
  @ApiProperty({ minLength: 1, maxLength: 2000 }) comment!: string;
}
class HomeworkCommentResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() comment!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}
class HomeworkFeedbackInputResponse {
  @ApiProperty({ format: 'uuid' }) itemId!: string;
  @ApiProperty({ format: 'uuid' }) inputId!: string;
  @ApiProperty({ type: Number, nullable: true }) answerRevision!: number | null;
  @ApiProperty({ enum: feedbackOutcomes, example: 'incorrect' }) outcome!: string;
  @ApiProperty({ type: [HomeworkCommentResponse] }) comments!: HomeworkCommentResponse[];
  @ApiProperty({ type: [String], example: ['went'] }) solutions!: string[];
}

class HomeworkFeedbackResponse {
  @ApiProperty({ format: 'uuid' }) revisionId!: string;
  @ApiProperty({ type: [HomeworkFeedbackInputResponse] }) inputs!: HomeworkFeedbackInputResponse[];
}

class HomeworkDetailResponse extends HomeworkSummaryResponse {
  @ApiProperty() canReview!: boolean;
  @ApiProperty({ type: HomeworkWorkResponse, nullable: true }) work!: HomeworkWorkResponse | null;
  @ApiProperty({
    type: HomeworkFeedbackResponse,
    nullable: true,
    description: 'Null before submission. Submitted results are scoped to the locked revision.',
  })
  feedback!: HomeworkFeedbackResponse | null;
  @ApiProperty({ type: [HomeworkTaskResponse] }) tasks!: HomeworkTaskResponse[];
}

@ApiTags('Homework')
@ApiCookieAuth()
@Controller('homework')
class HomeworkController {
  constructor(
    private readonly homework: Homework,
    private readonly repository: PostgresHomework,
    private readonly storage: LessonImageStorage
  ) {}

  @Get(':id/items/:itemId/image')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async image(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string
  ) {
    const asset = await this.repository.image(request.user, id, itemId);
    if (!asset) throw new NotFoundException('Task image is unavailable.');
    const stream = await this.storage.get(asset.objectKey);
    if (!stream) throw new NotFoundException('Task image is unavailable.');
    return new StreamableFile(Readable.from(stream), { type: asset.mediaType });
  }

  @Post()
  @Header('Cache-Control', 'private, no-store')
  @ApiBody({ type: CreateHomework })
  @ApiCreatedResponse({ type: HomeworkDetailResponse })
  assign(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.handle(() => this.homework.assign(request.user, body));
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: [HomeworkSummaryResponse] })
  list(@Req() request: AuthenticatedRequest) {
    return this.handle(() => this.homework.list(request.user));
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: HomeworkDetailResponse })
  detail(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.handle(() => this.homework.detail(request.user, id));
  }

  @Put(':id/items/:itemId/inputs/:inputId/answer')
  @Header('Cache-Control', 'private, no-store')
  @ApiBody({ type: SaveHomeworkAnswer })
  @ApiOkResponse({ type: HomeworkAnswerReceipt })
  @ApiResponse({ status: 409, description: 'Stale edit, altered retry, or locked homework.' })
  saveAnswer(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Param('inputId', ParseUUIDPipe) inputId: string,
    @Body() body: unknown
  ) {
    return this.handle(() => this.homework.saveAnswer(request.user, { id, itemId, inputId }, body));
  }

  @Put(':id/items/:itemId/inputs/:inputId/comments/:commentId')
  @Header('Cache-Control', 'private, no-store')
  @ApiBody({ type: SaveHomeworkReview })
  @ApiOkResponse({ type: HomeworkDetailResponse })
  @ApiResponse({
    status: 404,
    description: 'Submitted written answer or active connection unavailable.',
  })
  @ApiResponse({ status: 409, description: 'Changed retry or locked submission.' })
  review(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Param('inputId', ParseUUIDPipe) inputId: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @Body() body: unknown
  ) {
    return this.handle(() =>
      this.homework.review(request.user, { id, itemId, inputId }, commentId, body)
    );
  }

  @Post(':id/submit')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiBody({ type: SubmitHomework })
  @ApiOkResponse({ type: HomeworkDetailResponse })
  @ApiResponse({
    status: 409,
    description: 'Attempt or answer snapshot changed, or homework is locked.',
  })
  @ApiResponse({ status: 422, description: 'Required answers are missing.' })
  submit(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown
  ) {
    return this.handle(() => this.homework.submit(request.user, id, body));
  }

  private async handle<T>(action: () => Promise<T>) {
    try {
      return await action();
    } catch (error) {
      if (error instanceof HomeworkError) {
        throw new HttpException(
          { code: error.code, message: error.message, statusCode: error.status },
          error.status
        );
      }
      throw error;
    }
  }
}

class HomeworkDatabase {
  readonly pool?: Pool;
  constructor(connectionString?: string) {
    if (connectionString) {
      this.pool = new Pool({ connectionString, max: 5, connectionTimeoutMillis: 10_000 });
      this.pool.on('error', () => {});
    }
  }
  async onModuleDestroy() {
    await this.pool?.end();
  }
}

@Module({
  imports: [LessonsModule],
  controllers: [HomeworkController],
  providers: [
    {
      provide: HomeworkDatabase,
      useFactory: (config: ConfigService) =>
        new HomeworkDatabase(config.get<string>('DATABASE_URL')),
      inject: [ConfigService],
    },
    {
      provide: PostgresHomework,
      useFactory: (database: HomeworkDatabase) => new PostgresHomework(database.pool),
      inject: [HomeworkDatabase],
    },
    {
      provide: Homework,
      useFactory: (repository: PostgresHomework) => new Homework(repository),
      inject: [PostgresHomework],
    },
  ],
})
export class HomeworkModule {}
