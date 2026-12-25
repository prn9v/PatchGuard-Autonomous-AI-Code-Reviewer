import { ConflictException, Injectable } from '@nestjs/common';
import type { User } from '@prisma/client';
import { Paginated } from '../../common/dto/paginated';
import { PaginationQueryDto, toSkipTake } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { isUniqueViolation } from '../../shared/utils/prisma-errors';
import { UserResponseDto } from './dto/user-response.dto';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: { name: string; email: string; passwordHash: string }): Promise<User> {
    try {
      return await this.prisma.user.create({ data });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('An account with this email already exists');
      }
      throw error;
    }
  }

  findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  async updateProfile(id: string, data: { name: string }): Promise<UserResponseDto> {
    return UserResponseDto.from(await this.prisma.user.update({ where: { id }, data }));
  }

  async list(query: PaginationQueryDto): Promise<Paginated<UserResponseDto>> {
    const [users, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        orderBy: [{ createdAt: query.sortOrder }, { id: 'asc' }],
        ...toSkipTake(query),
      }),
      this.prisma.user.count(),
    ]);
    return new Paginated(users.map(UserResponseDto.from), total, query);
  }
}
