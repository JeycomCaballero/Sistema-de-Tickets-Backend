import { IsString, MaxLength, MinLength } from 'class-validator';

export class ResponderTicketDto {
  @IsString()
  @MinLength(1, { message: 'El mensaje no puede estar vacio' })
  @MaxLength(4000)
  mensaje: string;
}
