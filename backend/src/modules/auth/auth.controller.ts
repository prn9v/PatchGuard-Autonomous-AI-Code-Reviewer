import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Response } from 'express';
import { ApiDataResponse } from '../../common/decorators/api-responses.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import type { AppConfig } from '../../config/configuration';
import { AUTH_COOKIE_NAME } from '../../shared/constants/auth';
import { APP_CONFIG } from '../../shared/constants/injection-tokens';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { UserResponseDto } from '../users/dto/user-response.dto';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { SessionResponseDto } from './dto/session-response.dto';

const CREDENTIAL_LIMIT = { default: { limit: 10, ttl: 60_000 } };

/**
 * Sign-in sets the JWT as an httpOnly cookie for the dashboard and also returns
 * it for API clients that prefer the Authorization header.
 */
@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Public()
  @Throttle(CREDENTIAL_LIMIT)
  @Post('register')
  @ApiDataResponse(SessionResponseDto, HttpStatus.CREATED)
  async register(
    @Body() dto: RegisterDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SessionResponseDto> {
    return this.withCookie(response, await this.auth.register(dto));
  }

  @Public()
  @Throttle(CREDENTIAL_LIMIT)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiDataResponse(SessionResponseDto)
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SessionResponseDto> {
    return this.withCookie(response, await this.auth.login(dto));
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  logout(@Res({ passthrough: true }) response: Response): void {
    response.clearCookie(AUTH_COOKIE_NAME, this.cookieOptions());
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiDataResponse(UserResponseDto)
  me(@CurrentUser() user: AuthenticatedUser): Promise<UserResponseDto> {
    return this.auth.currentUser(user.id);
  }

  private withCookie(response: Response, session: SessionResponseDto): SessionResponseDto {
    response.cookie(AUTH_COOKIE_NAME, session.accessToken, {
      ...this.cookieOptions(),
      maxAge: session.expiresIn * 1000,
    });
    return session;
  }

  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.frontendUrl.startsWith('https://'),
      path: '/',
    };
  }
}
