import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ConnectGithubDto {
  @ApiProperty({ description: 'The `code` query parameter GitHub added to the callback URL' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  code!: string;

  @ApiProperty({ description: 'The `state` query parameter GitHub returned' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  state!: string;
}
