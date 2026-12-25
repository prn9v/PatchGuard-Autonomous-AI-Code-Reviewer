import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import type { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { AppConfig } from '../../../config/configuration';
import { ACCESS_TOKEN_AUDIENCE, AUTH_COOKIE_NAME } from '../../../shared/constants/auth';
import { APP_CONFIG } from '../../../shared/constants/injection-tokens';
import type {
  AccessTokenPayload,
  AuthenticatedUser,
} from '../../../shared/interfaces/authenticated-user.interface';
import { UsersService } from '../../users/users.service';

function fromCookie(request: Request): string | null {
  const cookies = request.cookies as Record<string, unknown> | undefined;
  const token = cookies?.[AUTH_COOKIE_NAME];
  return typeof token === 'string' ? token : null;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly users: UsersService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        ExtractJwt.fromAuthHeaderAsBearerToken(),
        fromCookie,
      ]),
      secretOrKey: config.jwt.secret,
      algorithms: ['HS256'],
      audience: ACCESS_TOKEN_AUDIENCE,
    });
  }

  /** Reads the user each time, so role changes and deleted accounts take effect at once. */
  async validate({ sub }: AccessTokenPayload): Promise<AuthenticatedUser> {
    const user = await this.users.findById(sub);
    if (!user) throw new UnauthorizedException();
    return { id: user.id, email: user.email, role: user.role };
  }
}
