import {
  RequestMethod,
  ValidationPipe,
  type INestApplication,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export function configureApp(app: INestApplication) {
  const origins =
    app
      .get(ConfigService)
      .get<string>('CORS_ORIGINS')
      ?.split(',')
      .filter(Boolean) ?? [];
  if (origins.length) {
    app.enableCors({
      origin: origins,
      allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
    });
  }
  app.setGlobalPrefix('api', {
    exclude: [{ path: 'media/:filename', method: RequestMethod.GET }],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      validationError: { target: false, value: false },
    }),
  );
}
