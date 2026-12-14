import { Controller, Get, Param, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ChatService } from './chat.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';

@Controller('chat')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get('ticket/:id/stream')
  @UseGuards(JwtAuthGuard)
  stream(@Param('id') id: string, @Req() req: Request, @Res() res: Response): void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const cerrar = this.chat.registrar(id, res);

    const usuario = (req as Request & { user?: { sub: string; nombre: string; rol: string } })
      .user;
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
}
