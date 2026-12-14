import {
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { ChatService } from './chat.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';

interface UsuarioReq {
  sub: string;
  nombre: string;
  rol: string;
}

@Controller('chat')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get('ticket/:id/stream')
  @UseGuards(JwtAuthGuard)
  async stream(
    @Param('id') id: string,
    @Req() req: Request & { user?: UsuarioReq },
    @Res() res: Response,
  ): Promise<void> {
    const usuario = req.user as UsuarioReq;
    await this.chat.puedeAcceder(usuario, id);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const cerrar = this.chat.registrar(id, res);

    res.write(
      `event: conectado\ndata: ${JSON.stringify({ ticketId: id, tu: usuario?.sub ?? null, rol: usuario?.rol ?? null })}\n\n`,
    );

    const keepalive = setInterval(() => this.chat.keepalive(id), 25_000);

    req.on('close', () => {
      clearInterval(keepalive);
      cerrar();
      res.end();
    });
  }

  @Post('ticket/:id/escribiendo')
  @UseGuards(JwtAuthGuard)
  @Throttle({ chat: { limit: 60, ttl: 60_000 } })
  @HttpCode(200)
  async escribiendo(
    @Param('id') id: string,
    @Req() req: Request & { user?: UsuarioReq },
  ): Promise<{ ok: true }> {
    const usuario = req.user as UsuarioReq;
    await this.chat.puedeAcceder(usuario, id);
    this.chat.avisarEscribiendo(id, usuario.sub, usuario.nombre);
    return { ok: true };
  }
}
