import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { User } from '@prisma/client';
import type { AppConfig } from '../../config/configuration';
import { ACCESS_TOKEN_AUDIENCE } from '../../shared/constants/auth';
import { APP_CONFIG } from '../../shared/constants/injection-tokens';
import type { AccessTokenPayload } from '../../shared/interfaces/authenticated-user.interface';
import { UserResponseDto } from '../users/dto/user-response.dto';
import { UsersService } from '../users/users.service';
import type { LoginDto } from './dto/login.dto';
import type { RegisterDto } from './dto/register.dto';
import type { SessionResponseDto } from './dto/session-response.dto';
import { PasswordService } from './password.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly jwt: JwtService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async register({ name, email, password }: RegisterDto): Promise<SessionResponseDto> {
    const passwordHash = await this.passwords.hash(password);
    return this.issueSession(await this.users.create({ name, email, passwordHash }));
  }

  async login({ email, password }: LoginDto): Promise<SessionResponseDto> {
    const user = await this.users.findByEmail(email);
    const valid = await this.passwords.verify(user?.passwordHash, password);
    if (!user || !valid) throw new UnauthorizedException('Incorrect email or password');
    return this.issueSession(user);
  }

  async currentUser(id: string): Promise<UserResponseDto> {
    const user = await this.users.findById(id);
    if (!user) throw new UnauthorizedException();
    return UserResponseDto.from(user);
  }

  /** Shared by every sign-in method. A GitHub OAuth strategy only has to find the user and call this. */
  async issueSession(user: User): Promise<SessionResponseDto> {
    const { expiresInSeconds: expiresIn } = this.config.jwt;
    const payload: AccessTokenPayload = { sub: user.id };
    const accessToken = await this.jwt.signAsync(payload, {
      audience: ACCESS_TOKEN_AUDIENCE,
      expiresIn,
    });
    return { accessToken, expiresIn, user: UserResponseDto.from(user) };
  }
}
