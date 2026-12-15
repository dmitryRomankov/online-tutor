import {
  BadRequestException,
  Body,
  Controller,
  Header,
  Param,
  ParseUUIDPipe,
  Put,
  Req,
} from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiProperty, ApiResponse, ApiTags } from '@nestjs/swagger';
import { answerValueSchema, type AnswerValue } from '../../tasks/application/answer-value.js';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../../auth/http/auth.guard.js';
import { apiError, invalidSession, rejectedOrigin } from '../../docs/error-response.js';
import { ClassroomAnswers } from '../application/classroom-answers.js';

const edit = z.strictObject({
  clientEventId: z.uuid().transform((id) => id.toLowerCase()),
  expectedRevision: z.number().int().nonnegative().max(2147483646),
  activationRevision: z.number().int().positive().max(2147483647),
  value: answerValueSchema,
});

class SaveAnswerRequest {
  @ApiProperty({ format: 'uuid', description: 'Reuse this ID and the entire payload on retry.' })
  clientEventId!: string;
  @ApiProperty({ type: 'integer', minimum: 0 }) expectedRevision!: number;
  @ApiProperty({ type: 'integer', minimum: 1 }) activationRevision!: number;
  @ApiProperty({
    oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string', format: 'uuid' } }],
    nullable: true,
    description: 'Text, a choice ID, an array of choice IDs, or null to clear.',
  })
  value!: AnswerValue;
}

class SavedAnswerReceipt {
  @ApiProperty({ format: 'uuid' }) clientEventId!: string;
  @ApiProperty({ type: 'integer', minimum: 1 }) revision!: number;
  @ApiProperty({
    oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string', format: 'uuid' } }],
    nullable: true,
  })
  value!: AnswerValue;
}

@ApiTags('Classroom state')
@ApiCookieAuth()
@Controller('sessions/:id/items/:itemId/answers/:inputId')
export class ClassroomAnswersController {
  constructor(private readonly answers: ClassroomAnswers) {}

  @Put()
  @Header('Cache-Control', 'private, no-store')
  @ApiBody({ type: SaveAnswerRequest })
  @ApiResponse({ status: 200, type: SavedAnswerReceipt, description: 'Committed answer revision.' })
  @apiError(400, 'Answer does not match the active input.', {
    code: 'invalid_answer',
    message: 'Enter a valid answer for this field.',
  })
  @apiError(401, 'Sign in required.', invalidSession)
  @apiError(403, 'Student profile and allowed origin required.', rejectedOrigin, {
    code: 'answer_forbidden',
    message: 'Only the student can save a live answer.',
  })
  @apiError(404, 'Pinned input unavailable.', {
    code: 'not_found',
    message: 'Lesson content not found.',
  })
  @apiError(
    409,
    'The answer or classroom state changed.',
    { code: 'answer_conflict', message: 'A newer answer was saved. Review it before overwriting.' },
    { code: 'answer_event_conflict', message: 'This save ID was already used for another edit.' },
    { code: 'answer_inactive', message: 'This activity is no longer open for the requested edit.' }
  )
  @apiError(503, 'Lesson storage unavailable.', {
    code: 'unavailable',
    message: 'Lesson storage is temporarily unavailable.',
  })
  save(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) sessionId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Param('inputId', ParseUUIDPipe) inputId: string,
    @Body() body: unknown
  ) {
    const result = edit.safeParse(body);
    if (!result.success) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'invalid_answer',
        message: 'Enter a valid answer for this field.',
      });
    }
    return this.answers.save(request.user, { sessionId, itemId, inputId }, result.data);
  }
}
