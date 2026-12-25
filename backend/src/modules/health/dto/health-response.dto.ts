import { ApiProperty } from '@nestjs/swagger';

export type CheckStatus = 'up' | 'down';

export class HealthChecksDto {
  @ApiProperty({ enum: ['up', 'down'] }) database!: CheckStatus;
  @ApiProperty({ enum: ['up', 'down'] }) redis!: CheckStatus;
}

export class HealthResponseDto {
  @ApiProperty({ example: 'ok' }) status!: 'ok';
  @ApiProperty({ type: HealthChecksDto }) checks!: HealthChecksDto;
}
