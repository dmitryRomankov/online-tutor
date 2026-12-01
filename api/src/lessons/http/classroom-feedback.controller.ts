import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Put,
  Req,
} from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../../auth/http/auth.guard.js';
import { apiError, invalidSession, rejectedOrigin } from '../../docs/error-response.js';
import { ClassroomFeedback } from '../application/classroom-feedback.js';

const revision = z.number().int().positive().max(2147483647);
const automatic = z.strictObject({ activationRevision: revision });
const manual = automatic.extend({
  inputId: z.uuid(),
  reviewedRevision: revision,
  comment: z
    .string()
    .trim()
    .min(1)
    .max(2000)
    .refine((value) => !value.includes('\0') && !/[\uD800-\uDFFF]/u.test(value)),
});

function read<T>(schema: z.ZodType<T>, payload: unknown): T {
  const parsed = schema.safeParse(payload);
  if (!parsed.success)
    throw new BadRequestException({
      statusCode: 400,
      code: 'invalid_feedback',
      message: 'Check the feedback details and try again.',
    });
  return parsed.data;
}

@ApiTags('Classroom state')
@ApiCookieAuth()
@ApiResponse({ status: 204, description: 'Feedback publication committed.' })
@apiError(400, 'Invalid feedback for this task.', {
  code: 'invalid_feedback',
  message: 'Check the feedback details and try again.',
})
@apiError(401, 'Sign in required.', invalidSession)
@apiError(403, 'Tutor profile and allowed origin required.', rejectedOrigin, {
  code: 'forbidden',
  message: 'Only tutors can manage lessons.',
})
@apiError(404, 'Classroom content or reviewed answer unavailable.', {
  code: 'not_found',
  message: 'Lesson content not found.',
})
@apiError(
  409,
  'Feedback conflict.',
  { code: 'feedback_inactive', message: 'This activity is no longer open for feedback.' },
  { code: 'feedback_conflict', message: 'This feedback ID was already used.' }
)
@apiError(503, 'Lesson storage unavailable.', {
  code: 'unavailable',
  message: 'Lesson storage is temporarily unavailable.',
})
@Controller('sessions/:id/items/:itemId/feedback')
export class ClassroomFeedbackController {
  constructor(private readonly feedback: ClassroomFeedback) {}

  @Put('automatic')
  @HttpCode(204)
  @ApiBody({
    schema: {
      type: 'object',
      required: ['activationRevision'],
      properties: { activationRevision: { type: 'integer', minimum: 1 } },
    },
  })
  release(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) sessionId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() body: unknown
  ) {
    return this.feedback.release(request.user, { sessionId, itemId, ...read(automatic, body) });
  }

  @Put('comments/:commentId')
  @HttpCode(204)
  @ApiBody({
    schema: {
      type: 'object',
      required: ['activationRevision', 'inputId', 'reviewedRevision', 'comment'],
      properties: {
        activationRevision: { type: 'integer', minimum: 1 },
        inputId: { type: 'string', format: 'uuid' },
        reviewedRevision: { type: 'integer', minimum: 1 },
        comment: { type: 'string', minLength: 1, maxLength: 2000 },
      },
    },
  })
  publish(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) sessionId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Param('commentId', ParseUUIDPipe) id: string,
    @Body() body: unknown
  ) {
    const { activationRevision, ...details } = read(manual, body);
    return this.feedback.publish(
      request.user,
      { sessionId, itemId, activationRevision },
      { id, ...details }
    );
  }
}
