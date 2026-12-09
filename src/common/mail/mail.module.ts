import { Global, Module, type DynamicModule } from '@nestjs/common';
import { MailService, MAIL_MODULE_OPTIONS } from './mail.service';
import type { MailModuleOptions } from './mail.types';

@Global()
@Module({})
export class MailModule {
  static forRoot(options: MailModuleOptions): DynamicModule {
    return {
      module: MailModule,
      providers: [
        { provide: MAIL_MODULE_OPTIONS, useValue: options },
        MailService,
      ],
      exports: [MailService],
    };
  }

  static forRootAsync(opts: {
    useFactory: (
      ...args: unknown[]
    ) => Promise<MailModuleOptions> | MailModuleOptions;
    inject?: unknown[];
  }): DynamicModule {
    return {
      module: MailModule,
      providers: [
        {
          provide: MAIL_MODULE_OPTIONS,
          useFactory: opts.useFactory,
          inject: opts.inject as never,
        },
        MailService,
      ],
      exports: [MailService],
    };
  }
}
