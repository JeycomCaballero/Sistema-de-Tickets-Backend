import { IsBoolean, IsIn, IsOptional } from 'class-validator';

export class ActualizarTicketDto {
  @IsOptional()
  @IsIn(['abierto', 'en_proceso', 'resuelto'], { message: 'Estado invalido' })
  estado?: 'abierto' | 'en_proceso' | 'resuelto';

  @IsOptional()
  @IsBoolean()
  atendidoManual?: boolean;
}
