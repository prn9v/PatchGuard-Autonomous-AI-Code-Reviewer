import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ErrorBodyDto {
  @ApiProperty({ example: 400 }) statusCode!: number;
  @ApiProperty({ example: 'BAD_REQUEST' }) code!: string;
  @ApiProperty() message!: string;
  @ApiPropertyOptional({ description: 'Field errors or other context' }) details?: unknown;
  @ApiPropertyOptional({ description: 'Names the log entries of this request' }) requestId?: string;
}

export class ErrorResponseDto {
  @ApiProperty({ type: ErrorBodyDto }) error!: ErrorBodyDto;
}
