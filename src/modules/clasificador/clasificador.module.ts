import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Ticket } from '../../entities/ticket.entity';
import { Clasificacion } from '../../entities/clasificacion.entity';
import { EjecucionLote } from '../../entities/ejecucion-lote.entity';
import { ClasificadorService } from './clasificador.service';
import { LoteController } from './lote.controller';
import { AnalizarController } from './analizar.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Ticket, Clasificacion, EjecucionLote])],
  controllers: [LoteController, AnalizarController],
  providers: [ClasificadorService],
  exports: [ClasificadorService],
})
export class ClasificadorModule {}
