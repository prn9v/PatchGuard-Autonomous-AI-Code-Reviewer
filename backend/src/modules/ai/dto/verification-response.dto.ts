import { ApiProperty } from '@nestjs/swagger';
import {
  Prisma,
  VerificationResultKind,
  VerificationResultStatus,
  VerificationRunStatus,
  VerificationTarget,
} from '@prisma/client';
import type { StoredStep } from '../verification/verification-records';

export const verificationInclude = {
  results: { orderBy: [{ kind: 'asc' }, { status: 'asc' }, { testName: 'asc' }] },
} satisfies Prisma.VerificationRunInclude;
type RunRecord = Prisma.VerificationRunGetPayload<{ include: typeof verificationInclude }>;

export class VerificationStepDto {
  @ApiProperty({ enum: ['install', 'test', 'analysis'] }) kind!: 'install' | 'test' | 'analysis';
  @ApiProperty() tool!: string;
  @ApiProperty() command!: string;
  @ApiProperty({ enum: ['PASSED', 'FAILED', 'ERROR', 'TIMEOUT', 'OUT_OF_MEMORY'] }) outcome!: StoredStep['outcome'];
  @ApiProperty({ type: Number, nullable: true }) exitCode!: number | null;
  @ApiProperty({ description: 'Milliseconds' }) durationMs!: number;
  @ApiProperty() testCount!: number;
  @ApiProperty() stdout!: string;
  @ApiProperty() stderr!: string;
}

export class VerificationResultDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) findingId!: string | null;
  @ApiProperty({ enum: VerificationResultKind }) kind!: VerificationResultKind;
  @ApiProperty() testName!: string;
  @ApiProperty({ enum: VerificationResultStatus }) status!: VerificationResultStatus;
  @ApiProperty({ type: String, nullable: true }) output!: string | null;
  @ApiProperty({ type: String, nullable: true }) errorOutput!: string | null;
}

export class VerificationRunDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: VerificationRunStatus }) status!: VerificationRunStatus;
  @ApiProperty({ enum: VerificationTarget, description: 'BASE is the commit before the change' }) target!: VerificationTarget;
  @ApiProperty({ type: String, nullable: true }) executionEnvironment!: string | null;
  @ApiProperty() projectRoot!: string;
  @ApiProperty() commitSha!: string;
  @ApiProperty() startedAt!: Date;
  @ApiProperty({ type: Date, nullable: true }) completedAt!: Date | null;
  @ApiProperty({ type: Number, nullable: true, description: 'Milliseconds of all commands' }) duration!: number | null;
  @ApiProperty({ type: Number, nullable: true, description: 'Of the test command' }) exitCode!: number | null;
  @ApiProperty({ type: [String] }) notes!: string[];
  @ApiProperty({ type: [VerificationStepDto] }) steps!: VerificationStepDto[];
  @ApiProperty({ type: [VerificationResultDto] }) results!: VerificationResultDto[];

  static from({ reviewRunId: _run, steps, results, ...run }: RunRecord): VerificationRunDto {
    return {
      ...run,
      steps: steps as unknown as StoredStep[],
      results: results.map(({ verificationRunId: _parent, createdAt: _at, ...result }) => result),
    };
  }
}
