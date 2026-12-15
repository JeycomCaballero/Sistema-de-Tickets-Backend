import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Ticket } from '../../entities/ticket.entity';
import { Clasificacion } from '../../entities/clasificacion.entity';
import { Respuesta } from '../../entities/respuesta.entity';
import { TicketsController } from './tickets.controller';
import { TicketsService } from './tickets.service';
import { ClasificadorModule } from '../clasificador/clasificador.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Ticket, Clasificacion, Respuesta]),
    ClasificadorModule,
  ],
  controllers: [TicketsController],
  providers: [TicketsService],
  // El gateway del chat delega el guardado en este servicio.
  exports: [TicketsService],
})
export class TicketsModule {}
