import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsBoolean } from 'class-validator';

/** Reads `true` and `false` from a query string. `Boolean("false")` would be true. */
export const QueryBoolean = () =>
  applyDecorators(
    Transform(({ obj, key }: { obj: Record<string, unknown>; key: string }) => {
      const raw = obj[key];
      if (raw === 'true') return true;
      if (raw === 'false') return false;
      return raw;
    }),
    IsBoolean(),
  );
