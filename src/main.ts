import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import helmet from 'helmet';
import compression from 'compression';
import { AppModule } from './app.module';
import { setupSwagger } from './config/swagger.config';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  app.useLogger(app.get(Logger));
  app.use(helmet());
  app.use(compression());
  // Lets the page, served from another origin, read a download's file name.
  app.enableCors({ exposedHeaders: ['Content-Disposition'] });

  setupSwagger(app);
  setupSwagger(app, '/swagger');

  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
