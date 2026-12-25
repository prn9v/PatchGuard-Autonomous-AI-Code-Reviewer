import { applyDecorators, HttpStatus, Type } from '@nestjs/common';
import { ApiExtraModels, ApiResponse, getSchemaPath } from '@nestjs/swagger';
import { PaginationMetaDto } from '../dto/paginated';

/** Documents `{ data: Model }`. */
export const ApiDataResponse = <T extends Type<unknown>>(model: T, status = HttpStatus.OK) =>
  applyDecorators(
    ApiExtraModels(model),
    ApiResponse({
      status,
      schema: { required: ['data'], properties: { data: { $ref: getSchemaPath(model) } } },
    }),
  );

/** Documents `{ data: Model[], meta }`. */
export const ApiPaginatedResponse = <T extends Type<unknown>>(model: T) =>
  applyDecorators(
    ApiExtraModels(model, PaginationMetaDto),
    ApiResponse({
      status: HttpStatus.OK,
      schema: {
        required: ['data', 'meta'],
        properties: {
          data: { type: 'array', items: { $ref: getSchemaPath(model) } },
          meta: { $ref: getSchemaPath(PaginationMetaDto) },
        },
      },
    }),
  );
