import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export const JWT_AUTH_NAME = 'JWT-auth';

export function setupSwagger(app: INestApplication, path = '/swagger'): void {
  const config = new DocumentBuilder()
    .setTitle(process.env.SWAGGER_TITLE ?? 'Report and Analysis')
    .setDescription(
      process.env.SWAGGER_DESCRIPTION ??
        `API for reports and analytics for ${process.env.APP_NAME}`,
    )
    .setVersion(process.env.SWAGGER_VERSION ?? '0.0.1')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Paste the JWT returned by POST /auth/login (no "Bearer " prefix)',
        in: 'header',
      },
      JWT_AUTH_NAME,
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup(path, app, document, {
    swaggerOptions: {
      persistAuthorization: true,
    },
  });
}
