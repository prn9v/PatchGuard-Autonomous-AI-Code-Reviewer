import { ApiProperty } from '@nestjs/swagger';
import { GithubAccountType } from '@prisma/client';

export class GithubInstallationDto {
  @ApiProperty() installationId!: string;
  @ApiProperty() accountLogin!: string;
  @ApiProperty({ enum: GithubAccountType }) accountType!: GithubAccountType;
  @ApiProperty() suspended!: boolean;
  @ApiProperty({ description: 'Repositories of this installation that you can see' })
  repositoryCount!: number;
}

export class GithubStatusDto {
  @ApiProperty({ description: 'Whether the server has GitHub App credentials' })
  configured!: boolean;
  @ApiProperty({ description: 'Whether your GitHub account is linked' })
  connected!: boolean;
  @ApiProperty({ type: [GithubInstallationDto] })
  installations!: GithubInstallationDto[];
}

export class GithubConnectUrlsDto {
  @ApiProperty({ description: 'Install the app or change which repositories it can read' })
  installUrl!: string;
  @ApiProperty({ description: 'Refresh your access to repositories where the app is installed' })
  authorizeUrl!: string;
}

export class GithubConnectionDto {
  @ApiProperty() githubLogin!: string;
  @ApiProperty() repositoryCount!: number;
}
