import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Ticket } from '../tickets/entities/ticket.entity';
import { Clasificacion } from '../tickets/entities/clasificacion.entity';
import { ClasificadorService } from './clasificador.service';
import { LoteController } from './lote.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Ticket, Clasificacion])],
  controllers: [LoteController],
  providers: [ClasificadorService],
  exports: [ClasificadorService],
})
export class ClasificadorModule {}
