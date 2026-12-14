import { Injectable, Logger } from '@nestjs/common';
import type { Response } from 'express';

type Suscriptor = Response;

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);
  private readonly salas = new Map<string, Set<Suscriptor>>();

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
        // el cierre lo maneja el evento 'close' del response
      }
    }
  }
}
