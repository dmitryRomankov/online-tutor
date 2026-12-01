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
import { z } from 'zod';
import type { AuthenticatedRequest } from '../../auth/http/auth.guard.js';
import { apiError, invalidSession, rejectedOrigin } from '../../docs/error-response.js';
import { ClassroomActivation } from '../application/classroom-activation.js';

const selection = z.strictObject({
  lessonItemId: z.uuid(),
  expectedRevision: z.number().int().nonnegative().max(2147483647),
});

class SelectItemRequest {
  @ApiProperty({ format: 'uuid' }) lessonItemId!: string;
  @ApiProperty({ type: 'integer', minimum: 0 }) expectedRevision!: number;
}

class SelectedItemResponse {
  @ApiProperty({ type: 'integer', minimum: 1 }) activationRevision!: number;
}

@ApiTags('Classroom state')
@ApiCookieAuth()
@Controller('sessions/:id/active-item')
export class ClassroomActivationController {
  constructor(private readonly classroom: ClassroomActivation) {}

  @Put()
  @Header('Cache-Control', 'private, no-store')
  @ApiBody({ type: SelectItemRequest })
  @ApiResponse({ status: 200, type: SelectedItemResponse })
  @apiError(400, 'Invalid selection.', {
    code: 'invalid_selection',
    message: 'Choose a lesson item and its expected revision.',
  })
  @apiError(401, 'Sign in required.', invalidSession)
  @apiError(403, 'Tutor profile and allowed origin required.', rejectedOrigin, {
    code: 'forbidden',
    message: 'Only tutors can manage lessons.',
  })
  @apiError(404, 'Session or pinned item unavailable.', {
    code: 'not_found',
    message: 'Lesson content not found.',
  })
  @apiError(
    409,
    'Selection conflict.',
    {
      code: 'activation_conflict',
      message: 'The active item changed. Review the current selection.',
    },
    {
      code: 'classroom_inactive',
      message: 'Start the lesson before revealing an item. Only active lessons allow switches.',
    }
  )
  @apiError(503, 'Lesson storage unavailable.', {
    code: 'unavailable',
    message: 'Lesson storage is temporarily unavailable.',
  })
  select(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown
  ) {
    const result = selection.safeParse(body);
    if (!result.success)
      throw new BadRequestException({
        statusCode: 400,
        code: 'invalid_selection',
        message: 'Choose a lesson item and its expected revision.',
      });
    return this.classroom.select(request.user, id, result.data);
  }
}
