import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp } from './configure-app';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
  configureApp(app);
  const config = app.get(ConfigService);
  const swaggerSetting = config.get<string>('ENABLE_SWAGGER');
  const swaggerEnabled =
    swaggerSetting === undefined
      ? config.get<string>('NODE_ENV') !== 'production'
      : swaggerSetting === 'true';
  if (swaggerEnabled) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Marketplace Sviy API')
      .addBearerAuth()
      .build();
    const createDocument = () =>
      SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, createDocument, {
      jsonDocumentUrl: '/docs/openapi.json',
      raw: ['json'],
    });
  }
  await app.listen(
    config.getOrThrow<number>('PORT'),
    config.get<string>('HOST') || '127.0.0.1',
  );
}

void bootstrap();
