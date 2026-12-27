import { ApiProperty } from '@nestjs/swagger';

export class ImportResultDto {
  @ApiProperty({ description: 'False when the import goes on in the background. The counts are then 0.' }) finished!: boolean;
  @ApiProperty({ description: 'Connected repositories compared with GitHub' }) repositories!: number;
  @ApiProperty({ description: 'Pull requests that were new or had changed' }) updated!: number;
  @ApiProperty({ type: [String], description: 'Accounts and repositories that could not be read completely' }) failed!: string[];
}
