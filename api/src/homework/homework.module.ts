import {
  Body,
  Controller,
  Get,
  Header,
  HttpException,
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
  ApiTags,
} from '@nestjs/swagger';
import { Pool } from 'pg';
import type { AuthenticatedRequest } from '../auth/http/auth.guard.js';
import { Homework, HomeworkError } from './homework.js';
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
  @ApiProperty() participantName!: string;
  @ApiProperty({ enum: ['assigned', 'overdue', 'submitted', 'reviewed', 'returned'] })
  status!: string;
}

class HomeworkTaskResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) versionId!: string;
  @ApiProperty() title!: string;
  @ApiProperty() prompt!: string;
  @ApiProperty({ type: String, nullable: true }) passage!: string | null;
  @ApiProperty({ type: [String] }) choices!: string[];
}

class HomeworkDetailResponse extends HomeworkSummaryResponse {
  @ApiProperty({ type: [HomeworkTaskResponse] }) tasks!: HomeworkTaskResponse[];
}

@ApiTags('Homework')
@ApiCookieAuth()
@Controller('homework')
class HomeworkController {
  constructor(private readonly homework: Homework) {}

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
  controllers: [HomeworkController],
  providers: [
    {
      provide: HomeworkDatabase,
      useFactory: (config: ConfigService) =>
        new HomeworkDatabase(config.get<string>('DATABASE_URL')),
      inject: [ConfigService],
    },
    {
      provide: Homework,
      useFactory: (database: HomeworkDatabase) => new Homework(new PostgresHomework(database.pool)),
      inject: [HomeworkDatabase],
    },
  ],
})
export class HomeworkModule {}
