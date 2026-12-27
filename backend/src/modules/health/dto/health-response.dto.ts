import { ApiProperty } from '@nestjs/swagger';

export type CheckStatus = 'up' | 'down';
const status = { enum: ['up', 'down'] };

export class HealthChecksDto {
  @ApiProperty(status) database!: CheckStatus;
  @ApiProperty(status) redis!: CheckStatus;
  @ApiProperty({ ...status, description: 'Whether every queue has a worker' }) workers!: CheckStatus;
}

export class HealthResponseDto {
  @ApiProperty({ enum: ['ok', 'degraded'], description: 'degraded: the API answers, but background work stands still' })
  status!: 'ok' | 'degraded';
  @ApiProperty({ type: HealthChecksDto }) checks!: HealthChecksDto;
}

export class LivenessDto {
  @ApiProperty({ example: 'ok' }) status!: 'ok';
  @ApiProperty({ description: 'Seconds since the start' }) uptime!: number;
}
