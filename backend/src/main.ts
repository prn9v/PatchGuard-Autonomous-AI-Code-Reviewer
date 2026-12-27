import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp, setupSwagger } from './app.setup';
import { AppLogger } from './common/logging/app-logger';
import type { AppConfig } from './config/configuration';
import { APP_CONFIG } from './shared/constants/injection-tokens';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
    bufferLogs: true,
    // Open connections, such as live streams, must not keep a stopped process alive.
    forceCloseConnections: true,
  });
  const { port, logFormat } = app.get<AppConfig>(APP_CONFIG);
  app.useLogger(new AppLogger(logFormat));
  configureApp(app);
  setupSwagger(app);
  await app.listen(port);
  new Logger('Bootstrap').log(`API listening on port ${port}, docs at /api/docs`);
}

void bootstrap();
