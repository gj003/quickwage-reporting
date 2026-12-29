import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SuccessResponseInterceptor } from './common/interceptors/success.interceptor';
import { LoggerModule } from 'nestjs-pino';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { databaseConfig } from './config/database.config';
import { mailConfig } from './config/mail.config';
import { requestRedaction } from './common/logging/redact-request';
import { MailModule } from './common/mail/mail.module';
import { PdfModule } from './common/pdf/pdf.module';
import { XlsxModule } from './common/xlsx/xlsx.module';
import { ReportsModule } from './reports/reports.module';
import { DatabaseModule } from './database/database.module';
import { AuthModule } from './auth/auth.module';

console.info('process.env', process.env);

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        redact: requestRedaction,
        transport:
          process.env.NODE_ENV !== 'production'
            ? { target: 'pino-pretty', options: { singleLine: true } }
            : undefined,
      },
    }),
    TypeOrmModule.forRootAsync({
      useFactory: databaseConfig,
    }),
    MailModule.forRoot(mailConfig()),
    PdfModule,
    XlsxModule,
    ReportsModule,
    DatabaseModule,
    AuthModule,
  ],
  controllers: [AppController],
  providers: [AppService, { provide: APP_INTERCEPTOR, useClass: SuccessResponseInterceptor }],
})
export class AppModule {}
