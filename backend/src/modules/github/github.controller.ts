import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApiDataResponse } from '../../common/decorators/api-responses.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { ConnectGithubDto } from './dto/connect-github.dto';
import {
  GithubConnectionDto,
  GithubConnectUrlsDto,
  GithubStatusDto,
} from './dto/github-responses.dto';
import { GithubConnectionService } from './github-connection.service';

@ApiTags('GitHub')
@ApiBearerAuth()
@Controller('github')
export class GithubController {
  constructor(private readonly connection: GithubConnectionService) {}

  @Get('status')
  @ApiDataResponse(GithubStatusDto)
  status(@CurrentUser() user: AuthenticatedUser): Promise<GithubStatusDto> {
    return this.connection.status(user);
  }

  /** The URLs carry a signed state that expires after 15 minutes. */
  @Post('connect-urls')
  @HttpCode(HttpStatus.OK)
  @ApiDataResponse(GithubConnectUrlsDto)
  connectUrls(@CurrentUser() user: AuthenticatedUser): Promise<GithubConnectUrlsDto> {
    return this.connection.connectUrls(user);
  }

  /** Completes the GitHub redirect and imports the repositories you can read. */
  @Post('connect')
  @HttpCode(HttpStatus.OK)
  @ApiDataResponse(GithubConnectionDto)
  connect(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ConnectGithubDto,
  ): Promise<GithubConnectionDto> {
    return this.connection.connect(user, dto);
  }
}
