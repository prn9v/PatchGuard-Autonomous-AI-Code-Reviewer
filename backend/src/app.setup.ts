import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { REQUEST_ID_HEADER, requestLogging } from './common/logging/request-logging';
import type { AppConfig } from './config/configuration';
import { AUTH_COOKIE_NAME } from './shared/constants/auth';
import { APP_CONFIG } from './shared/constants/injection-tokens';
import { WEBHOOK_BODY_LIMIT, WEBHOOK_PATH } from './shared/constants/webhooks';

/** Shared by main.ts and the integration tests. Create the app with `bodyParser: false`. */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get<AppConfig>(APP_CONFIG);
  app.setGlobalPrefix('api');
  app.set('trust proxy', config.trustProxyHops);
  app.use(requestLogging);
  app.use(helmet());
  app.enableCors({ origin: config.frontendUrl, credentials: true, exposedHeaders: [REQUEST_ID_HEADER] });
  // Webhooks keep their raw bytes for the signature check; other routes get small JSON bodies.
  app.use(WEBHOOK_PATH, express.raw({ type: () => true, limit: WEBHOOK_BODY_LIMIT }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.enableShutdownHooks();
}

/** Serves Swagger UI at /api/docs and the document at /api/docs-json. */
export function setupSwagger(app: NestExpressApplication): void {
  const options = new DocumentBuilder()
    .setTitle('PatchGuard API')
    .setDescription(
      'Successful responses are `{ data }`, or `{ data, meta }` for lists. Errors are `{ error }`.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .addCookieAuth(AUTH_COOKIE_NAME)
    .build();
  SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, options));
}
