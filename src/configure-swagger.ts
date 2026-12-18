import type { INestApplication } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { Request, Response } from 'express';

export function configureSwagger(app: INestApplication, config: ConfigService) {
  const setting = config.get<string>('ENABLE_SWAGGER');
  const enabled =
    setting === undefined
      ? config.get<string>('NODE_ENV') !== 'production'
      : setting === 'true';
  if (!enabled) return;

  // Explicit paths let Vercel trace the browser assets into the function.
  const assets = {
    'swagger-ui.css': require.resolve('swagger-ui-dist/swagger-ui.css'),
    'swagger-ui-bundle.js': require.resolve(
      'swagger-ui-dist/swagger-ui-bundle.js',
    ),
    'swagger-ui-standalone-preset.js': require.resolve(
      'swagger-ui-dist/swagger-ui-standalone-preset.js',
    ),
    'favicon-16x16.png': require.resolve('swagger-ui-dist/favicon-16x16.png'),
    'favicon-32x32.png': require.resolve('swagger-ui-dist/favicon-32x32.png'),
  };

  const adapter = app.getHttpAdapter();
  for (const [name, path] of Object.entries(assets)) {
    adapter.get(`/docs/${name}`, (_request: Request, response: Response) => {
      response.sendFile(path);
    });
  }

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Marketplace Sviy API')
    .addBearerAuth()
    .build();

  SwaggerModule.setup(
    'docs',
    app,
    () => SwaggerModule.createDocument(app, swaggerConfig),
    {
      jsonDocumentUrl: '/docs/openapi.json',
      raw: ['json'],
    },
  );
}
