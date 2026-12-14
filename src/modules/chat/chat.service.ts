import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { Response } from 'express';
import { Ticket } from '../../entities/ticket.entity';

type Suscriptor = Response;

interface UsuarioChat {
  sub: string;
  rol: string;
}

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);
  private readonly salas = new Map<string, Set<Suscriptor>>();
  private readonly ultimaSenal = new Map<string, number>();

  constructor(
    @InjectRepository(Ticket)
    private readonly tickets: Repository<Ticket>,
  ) {}

  async puedeAcceder(usuario: UsuarioChat, ticketId: string): Promise<void> {
    const ticket = await this.tickets.findOne({ where: { id: ticketId } });
    if (!ticket) throw new NotFoundException('Ticket no encontrado');
    if (usuario.rol !== 'admin' && ticket.usuarioId !== usuario.sub) {
      throw new ForbiddenException('Ese ticket no es tuyo');
    }
  }

  registrar(ticketId: string, res: Suscriptor): () => void {
    let sala = this.salas.get(ticketId);
    if (!sala) {
      sala = new Set();
      this.salas.set(ticketId, sala);
    }
    sala.add(res);
    this.logger.log(`SSE conectado al ticket ${ticketId} (${sala.size} en sala).`);
    return () => {
      sala?.delete(res);
      if (sala && sala.size === 0) this.salas.delete(ticketId);
      this.logger.log(`SSE desconectado del ticket ${ticketId}.`);
    };
  }

  difundir(ticketId: string, evento: string, payload: unknown): void {
    const sala = this.salas.get(ticketId);
    if (!sala || sala.size === 0) return;
    const data = JSON.stringify(payload);
    const frame = `event: ${evento}\ndata: ${data}\n\n`;
    for (const res of sala) {
      try {
        res.write(frame);
      } catch (error) {
        this.logger.warn(`No se pudo escribir en un SSE del ticket ${ticketId}: ${(error as Error).message}`);
      }
    }
  }

  keepalive(ticketId: string): void {
    const sala = this.salas.get(ticketId);
    if (!sala) return;
    for (const res of sala) {
      try {
        res.write(`: keepalive\n\n`);
      } catch {
      }
    }
  }

  avisarEscribiendo(ticketId: string, usuarioId: string, nombre: string): void {
    const clave = `${ticketId}:${usuarioId}`;
    const ahora = Date.now();
    if (ahora - (this.ultimaSenal.get(clave) ?? 0) < 1_200) return;
    this.ultimaSenal.set(clave, ahora);
    this.difundir(ticketId, 'escribiendo', { usuarioId, nombre });
  }
}
