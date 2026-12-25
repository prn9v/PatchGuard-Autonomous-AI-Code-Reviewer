import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { configuration } from './configuration';
import { APP_CONFIG } from '../shared/constants/injection-tokens';

/** Loads .env, validates it, and provides the typed result as APP_CONFIG. */
@Global()
@Module({
  imports: [ConfigModule.forRoot({ cache: true })],
  providers: [{ provide: APP_CONFIG, useFactory: configuration }],
  exports: [APP_CONFIG],
})
export class AppConfigModule {}
