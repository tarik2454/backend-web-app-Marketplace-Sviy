import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap/configure-app';
import { configureSwagger } from './bootstrap/configure-swagger';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
  configureApp(app);
  const config = app.get(ConfigService);
  configureSwagger(app, config);
  await app.listen(config.getOrThrow<number>('PORT'), config.get<string>('HOST') || '127.0.0.1');
}

void bootstrap();
