import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Ticket } from './entities/ticket.entity';
import { Clasificacion } from './entities/clasificacion.entity';
import { TicketsController } from './tickets.controller';
import { TicketsService } from './tickets.service';
import { ClasificadorModule } from '../clasificador/clasificador.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Ticket, Clasificacion]),
    ClasificadorModule,
  ],
  controllers: [TicketsController],
  providers: [TicketsService],
})
export class TicketsModule {}
