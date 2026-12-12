import { IsEmail, IsString, MaxLength } from 'class-validator';

export class LoginDto {
  @IsEmail({}, { message: 'Email invalido' })
  @MaxLength(120)
  email: string;

  @IsString()
  @MaxLength(72)
  password: string;
}
