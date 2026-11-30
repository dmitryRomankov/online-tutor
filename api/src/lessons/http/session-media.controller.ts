import {
  Controller,
  Header,
  HttpCode,
  HttpException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiProperty, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedRequest } from '../../auth/http/auth.guard.js';
import { apiError, invalidSession, rejectedOrigin } from '../../docs/error-response.js';
import { SessionMedia, SessionMediaError } from '../application/session-media.js';

class MediaCredentialsResponse {
  @ApiProperty({ description: 'LiveKit WebSocket URL' }) serverUrl!: string;
  @ApiProperty({ description: 'Short-lived participant token' }) token!: string;
}

const failures = {
  media_missing: { statusCode: 404, message: 'Classroom unavailable.' },
  media_inactive: {
    statusCode: 409,
    message: 'Audio and video are available only during an active lesson.',
  },
  media_unavailable: {
    statusCode: 503,
    message: 'Audio and video are temporarily unavailable. Try again.',
  },
} as const;

@ApiTags('Classroom media')
@ApiCookieAuth()
@Controller('sessions/:id/media-token')
export class SessionMediaController {
  constructor(private readonly media: SessionMedia) {}

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiResponse({ status: 200, type: MediaCredentialsResponse })
  @apiError(401, 'Sign in required.', invalidSession)
  @apiError(403, 'Allowed origin required.', rejectedOrigin)
  @apiError(404, 'Classroom unavailable.', {
    code: 'media_missing',
    message: failures.media_missing.message,
  })
  @apiError(409, 'Classroom not active.', {
    code: 'media_inactive',
    message: failures.media_inactive.message,
  })
  @apiError(503, 'Media unavailable.', {
    code: 'media_unavailable',
    message: failures.media_unavailable.message,
  })
  async credentials(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    try {
      return await this.media.credentials(request.user, id);
    } catch (error) {
      if (!(error instanceof SessionMediaError)) throw error;
      const body = failures[error.code];
      throw new HttpException({ ...body, code: error.code }, body.statusCode);
    }
  }
}
