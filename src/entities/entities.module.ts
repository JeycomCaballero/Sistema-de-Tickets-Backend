import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Ticket } from './ticket.entity';
import { Clasificacion } from './clasificacion.entity';
import { Respuesta } from './respuesta.entity';
import { Usuario } from './usuario.entity';
import { Sesion } from './sesion.entity';
import { EjecucionLote } from './ejecucion-lote.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Ticket,
      Clasificacion,
      Respuesta,
      Usuario,
      Sesion,
      EjecucionLote,
    ]),
  ],
  exports: [TypeOrmModule],
})
export class EntitiesModule {}
