import { Module } from '@nestjs/common';
import { ClasificadorService } from './clasificador.service';
import { LoteController } from './lote.controller';
import { AnalizarController } from './analizar.controller';

@Module({
  controllers: [LoteController, AnalizarController],
  providers: [ClasificadorService],
  exports: [ClasificadorService],
})
export class ClasificadorModule {}
