import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { ClasificadorService } from './clasificador.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';

export class AnalizarDto {
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  texto: string;
}

@Controller('clasificador')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class AnalizarController {
  constructor(private readonly clasificador: ClasificadorService) {}

  @Post('analizar')
  @Throttle({ clasificador: { limit: 20, ttl: 60_000 } })
  analizar(@Body() dto: AnalizarDto) {
    // Consola de administración: con rescate local, para que una cuota agotada
    // no deje la pestaña "Clasificación IA" mandando todo a revisión manual.
    return this.clasificador.clasificar(dto.texto, { rescateLocal: true });
  }
}
