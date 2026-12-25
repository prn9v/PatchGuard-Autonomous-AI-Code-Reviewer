import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { GithubApiService } from './github-api.service';
import { GithubAppAuthService } from './github-app-auth.service';
import { GithubConnectionService } from './github-connection.service';
import { GithubHttpService } from './github-http.service';
import { GithubUserApiService } from './github-user-api.service';
import { GithubController } from './github.controller';
import { InstallationsService } from './installations.service';

@Module({
  imports: [AuthModule],
  controllers: [GithubController],
  providers: [
    GithubApiService,
    GithubAppAuthService,
    GithubConnectionService,
    GithubHttpService,
    GithubUserApiService,
    InstallationsService,
  ],
  exports: [GithubApiService, InstallationsService],
})
export class GithubModule {}
