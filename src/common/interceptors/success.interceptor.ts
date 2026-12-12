import {
  CallHandler,
  ExecutionContext,
  HttpArgumentsHost,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Response } from 'express';
import { Observable, map } from 'rxjs';
import { SuccessResponseDTO } from 'src/common/classes/pagination.dto';

@Injectable()
export class SuccessResponseInterceptor<T> implements NestInterceptor<T, SuccessResponseDTO> {
  intercept(context: ExecutionContext, next: CallHandler<T>): Observable<SuccessResponseDTO> {
    const http: HttpArgumentsHost = context.switchToHttp();
    const res = http.getResponse<Response>();

    return next.handle().pipe(
      map((data: T): SuccessResponseDTO => {
        const statusCode = res.statusCode ?? 200;
        const localMessage =
          (res.locals && typeof res.locals.message === 'string' ? res.locals.message : undefined) ??
          undefined;

        return {
          statusCode,
          status: true,
          response: data ?? null,
          message: localMessage ?? 'Success',
          timestamp: new Date().toISOString(),
        };
      }),
    );
  }
}
