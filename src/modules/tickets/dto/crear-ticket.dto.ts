import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CrearTicketDto {
  @IsOptional()
  @IsString()
  @MaxLength(120, { message: 'El titulo no puede pasar de 120 caracteres' })
  titulo?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  texto: string;
}
