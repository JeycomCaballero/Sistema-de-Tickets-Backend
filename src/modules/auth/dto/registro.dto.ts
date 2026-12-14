import {
  IsEmail,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RegistroDto {
  @IsEmail({}, { message: 'Email invalido' })
  @MaxLength(120)
  email: string;

  @IsString()
  @MinLength(2, { message: 'El nombre debe tener al menos 2 caracteres' })
  @MaxLength(80)
  nombre: string;

  @IsString()
  @MinLength(8, { message: 'La clave debe tener al menos 8 caracteres' })
  @MaxLength(72)
  @Matches(/^[^\s]+$/, { message: 'La clave no puede contener espacios' })
  @Matches(/[A-Za-z]/, { message: 'La clave debe incluir al menos una letra' })
  @Matches(/[0-9]/, { message: 'La clave debe incluir al menos un numero' })
  password: string;
}
