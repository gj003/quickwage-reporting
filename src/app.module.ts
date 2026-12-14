import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { HrmsAuthGuard } from './auth/hrms-auth.guard.js';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { databaseConfig } from './config/database.config';
import { mailConfig } from './config/mail.config';
import { MailModule } from './common/mail/mail.module';
import { PdfModule } from './common/pdf/pdf.module';
import { XlsxModule } from './common/xlsx/xlsx.module';
import { ReportsModule } from './reports/reports.module';
import { DatabaseModule } from './database/database.module';

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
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
  ],
  controllers: [AppController],
  providers: [AppService, { provide: APP_GUARD, useClass: HrmsAuthGuard }],
})
export class AppModule {}
