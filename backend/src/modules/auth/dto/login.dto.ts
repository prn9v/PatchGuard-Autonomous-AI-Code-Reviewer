import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, Length } from 'class-validator';
import { NormalizeEmail } from '../../../common/decorators/trim.decorator';

export class LoginDto {
  @ApiProperty({ format: 'email' })
  @NormalizeEmail()
  @IsEmail()
  email!: string;

  @ApiProperty()
  @IsString()
  @Length(1, 128)
  password!: string;
}
