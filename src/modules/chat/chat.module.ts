import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Ticket } from '../../entities/ticket.entity';
import { Sesion } from '../../entities/sesion.entity';
import { Usuario } from '../../entities/usuario.entity';
import { TicketsModule } from '../tickets/tickets.module';
import { ChatRegistry } from './chat.registry';
import { ChatGateway } from './chat.gateway';

/**
 * Chat en vivo sobre WebSocket. El módulo es global para que tickets.service
 * difunda eventos sin importar nada; a cambio importa TicketsModule porque el
 * gateway delega el guardado en TicketsService (no al revés: el servicio solo
 * conoce ChatRegistry, sin ciclo).
 */
@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([Ticket, Sesion, Usuario]),
    TicketsModule,
  ],
  providers: [ChatRegistry, ChatGateway],
  exports: [ChatRegistry],
})
export class ChatModule {}
