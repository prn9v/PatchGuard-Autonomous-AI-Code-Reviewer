import { ApiProperty } from '@nestjs/swagger';
import { User, UserRole } from '@prisma/client';

export class UserResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() email!: string;
  @ApiProperty({ enum: UserRole }) role!: UserRole;
  @ApiProperty({ type: String, nullable: true }) githubUserId!: string | null;
  @ApiProperty({ type: String, nullable: true }) avatarUrl!: string | null;
  @ApiProperty() createdAt!: Date;

  /** Lists fields one by one so that passwordHash can never slip into a response. */
  static from(user: User): UserResponseDto {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      githubUserId: user.githubUserId?.toString() ?? null,
      avatarUrl: user.avatarUrl,
      createdAt: user.createdAt,
    };
  }
}
