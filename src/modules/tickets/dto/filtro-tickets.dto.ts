import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class FiltroTicketsDto {
  @IsOptional()
  @IsIn(['abierto', 'en_proceso', 'resuelto'], { message: 'Estado invalido' })
  estado?: 'abierto' | 'en_proceso' | 'resuelto';

  @IsOptional()
  @IsIn(['alta', 'normal'], { message: 'Prioridad invalida' })
  prioridad?: 'alta' | 'normal';

  @IsOptional()
  @IsIn(['acceso', 'facturacion', 'falla_tecnica', 'otro'], {
    message: 'Categoria invalida',
  })
  categoria?: 'acceso' | 'facturacion' | 'falla_tecnica' | 'otro';

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  revision?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @IsOptional()
  @IsIn(['usuario', 'lote'], { message: 'Origen invalido' })
  origen?: 'usuario' | 'lote';
}

