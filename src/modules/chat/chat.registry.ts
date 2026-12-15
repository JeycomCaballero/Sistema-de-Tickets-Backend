import { Injectable, Logger } from '@nestjs/common';
import type { Server } from 'socket.io';
import type { Respuesta } from '../../entities/respuesta.entity';
import type { EstadoTicket } from '../../entities/ticket.entity';

/** Una respuesta "previa": viaja a la sala ANTES de tocar la base de datos. */
export interface PreviaRespuesta {
  /** 'srv-…' — temporal: se reemplaza por la respuesta real al confirmar. */
  id: string;
  ticketId: string;
  autorId: string;
  autorNombre: string;
  esStaff: boolean;
  mensaje: string;
  imagenes: Respuesta['imagenes'];
  creadoEn: string;
  pendiente: true;
}

const sala = (ticketId: string) => `ticket:${ticketId}`;

/**
 * Puerta única de difusión del chat en vivo.
 *
 * El gateway registra aquí el servidor de socket.io al arrancar, y el resto
 * del sistema (tickets.service al guardar una respuesta o cambiar un estado)
 * difunde a través de esta clase. Así ninguna ruta de negocio conoce sockets:
 * solo salas y nombres de eventos. Si no hay servidor registrado —pruebas,
 * arranque parcial— los métodos no hacen nada.
 *
 * Por qué una clase aparte y no el gateway directo: tickets.service necesita
 * difundir, y si dependiera del gateway el grafo se volvería circular
 * (gateway → TicketsService → gateway). Esta clase no depende de nadie.
 */
@Injectable()
export class ChatRegistry {
  private readonly logger = new Logger(ChatRegistry.name);
  private servidor: Server | null = null;

  registrar(servidor: Server): void {
    this.servidor = servidor;
    this.logger.log('Salas de chat listas (socket.io).');
  }

  /** Confirmación definitiva: la respuesta ya existe en la base. */
  difundirMensaje(
    ticketId: string,
    respuesta: Respuesta,
    estado: EstadoTicket,
  ): void {
    this.enviar(ticketId, 'mensaje', { respuesta, estado });
  }

  /** Mensaje validado pero aún sin guardar: todos lo ven al instante. */
  difundirPrevia(ticketId: string, previa: PreviaRespuesta, excepto: string) {
    try {
      this.servidor
        ?.to(sala(ticketId))
        .except(excepto)
        .emit('previa', { respuesta: previa });
    } catch (error) {
      this.logger.warn(
        'No se pudo difundir la previa del ticket ' +
          ticketId +
          ': ' +
          (error as Error).message,
      );
    }
  }

  /** La base no confirmó: se retira la previa para que nadie vea un fantasma. */
  retirarPrevia(ticketId: string, idPrevia: string): void {
    this.enviar(ticketId, 'retirar', { ticketId, id: idPrevia });
  }

  difundirEstado(ticketId: string, estado: EstadoTicket): void {
    this.enviar(ticketId, 'estado', { id: ticketId, estado });
  }

  escribir(ticketId: string, usuarioId: string, nombre: string, excepto: string) {
    try {
      this.servidor
        ?.to(sala(ticketId))
        .except(excepto)
        .emit('escribiendo', { usuarioId, nombre });
    } catch {
      // una señal de escritura perdida no merece ruido en el log
    }
  }

  private enviar(ticketId: string, evento: string, payload: unknown): void {
    if (!this.servidor) return;
    try {
      this.servidor.to(sala(ticketId)).emit(evento, payload);
    } catch (error) {
      this.logger.warn(
        'No se pudo difundir "' +
          evento +
          '" en el ticket ' +
          ticketId +
          ': ' +
          (error as Error).message,
      );
    }
  }
}
