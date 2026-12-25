import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { SSE_METADATA } from '@nestjs/common/constants';
import { map, Observable } from 'rxjs';
import { Paginated } from '../dto/paginated';

/** Gives every successful response the shape `{ data }` or `{ data, meta }`. */
@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler<unknown>): Observable<unknown> {
    // Server-sent events have their own format.
    if (Reflect.getMetadata(SSE_METADATA, context.getHandler())) return next.handle();
    return next.handle().pipe(
      map((value) => {
        if (value === undefined) return undefined; // 204 No Content
        if (value instanceof Paginated) return { data: value.items, meta: value.meta };
        return { data: value };
      }),
    );
  }
}
