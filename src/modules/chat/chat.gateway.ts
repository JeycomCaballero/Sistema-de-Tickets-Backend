import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { Repository } from 'typeorm';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { Ticket } from '../../entities/ticket.entity';
import { Sesion } from '../../entities/sesion.entity';
import { Usuario } from '../../entities/usuario.entity';
import { TicketsService } from '../tickets/tickets.service';
import { ChatRegistry, type PreviaRespuesta } from './chat.registry';

/** Piso mínimo entre mensajes del mismo socket: frena ráfagas maliciosas. */
const MS_ENTRE_MENSAJES = 300;
/** Una señal de "escribiendo" cada 1,2 s como máximo, igual que antes. */
const MS_ENTRE_SENALES = 1_200;

interface UsuarioSocket {
  sub: string;
  sid: string;
  email: string;
  nombre: string;
  rol: string;
}

interface EntradaMensaje {
  ticketId?: string;
  mensaje?: string;
  imagenes?: { url: string; nombre: string; tipo: string; tamano: number }[];
}

export type RespuestaAck =
  | { ok: true; respuesta: unknown; estado: string }
  | { ok: false; error: string };

/**
 * El handshake del WebSocket NO pasa por el CORS de Express (socket.io atiende
 * su propio listener sobre el mismo servidor HTTP): las mismas reglas de
 * FRONTEND_URL se aplican aquí, con el navegador abierto en desarrollo.
 */
const ORIGENES_CHAT = (process.env.FRONTEND_URL ?? '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

/**
 * Capa en vivo del chat por ticket (WebSocket con socket.io).
 *
 * Por qué socket.io y no SSE: un solo canal bidireccional con salas,
 * confirmaciones (ack), latido y reconexión con retroceso incorporados.
 *
 * La clave de la velocidad está en el orden: al recibir un mensaje válido
 * se difunde una PREVIA a la sala de inmediato —la base de datos está en
 * otra región y cuesta cientos de milisegundos por consulta—, la respuesta
 * se guarda en segundo plano y la confirmación definitiva reemplaza la
 * previa. Si la base falla, se retira la previa y nadie ve un fantasma.
 */
@WebSocketGateway({
  namespace: '/chat',
  cors: {
    origin: ORIGENES_CHAT.length > 0 ? ORIGENES_CHAT : true,
    credentials: true,
  },
})
export class ChatGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(ChatGateway.name);
  private readonly ultimoMensaje = new Map<string, number>();
  private readonly ultimaSenal = new Map<string, number>();

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly registry: ChatRegistry,
    private readonly ticketsService: TicketsService,
    @InjectRepository(Ticket)
    private readonly tickets: Repository<Ticket>,
    @InjectRepository(Sesion)
    private readonly sesiones: Repository<Sesion>,
    @InjectRepository(Usuario)
    private readonly usuarios: Repository<Usuario>,
  ) {}

  afterInit(): void {
    // Autenticación en el APRETÓN DE MANOS: una sesión muerta se rechaza
    // antes de que exista la conexión. Hacerlo tras conectar (en
    // handleConnection) deja al cliente "conectado" un instante con una
    // sesión inválida: sus mensajes esperan una confirmación que nunca
    // llega y el error aparece agotado el tiempo de espera.
    this.server.use(async (socket: Socket, next: (err?: Error) => void) => {
      const usuario = await this.verificarSesion(socket);
      if (!usuario) {
        next(new Error('La sesión ya no es válida'));
        return;
      }
      socket.data.usuario = usuario;
      next();
    });
    this.registry.registrar(this.server);
  }

  /** Red de seguridad: si el middleware no dejó usuario, no hay conexión. */
  handleConnection(client: Socket): void {
    if (!client.data.usuario) client.disconnect(true);
  }

  /**
   * Mismo criterio que el JwtAuthGuard de HTTP, pero UNA vez por conexión
   * (las conexiones viven minutos, no milisegundos): JWT verificado más
   * sesión vigente en base.
   */
  private async verificarSesion(socket: Socket): Promise<UsuarioSocket | null> {
    const token =
      (socket.handshake.auth?.token as string | undefined) ??
      (socket.handshake.query?.token as string | undefined) ??
      null;

    let usuario: UsuarioSocket | null = null;
    try {
      usuario = await this.jwt.verifyAsync<UsuarioSocket>(token ?? '', {
        secret: this.config.get<string>('JWT_SECRET'),
      });
    } catch {
      return null;
    }
    if (!usuario?.sub || !usuario.sid) return null;

    const vigente = await this.sesiones
      .createQueryBuilder('sesion')
      .innerJoin(Usuario, 'usuario', 'usuario.id = sesion.usuario_id')
      .where('sesion.id = :sid', { sid: usuario.sid })
      .andWhere('sesion.revocada = false')
      .andWhere('sesion.expira_en > now()')
      .andWhere('usuario.id = :sub', { sub: usuario.sub })
      .andWhere('usuario.activo = true')
      .getExists();
    return vigente ? usuario : null;
  }

  handleDisconnect(client: Socket): void {
    this.ultimoMensaje.delete(client.id);
    this.ultimaSenal.delete(client.id);
  }

  /** Entrar a la sala de un ticket: la misma regla de acceso que el REST. */
  @SubscribeMessage('unirse')
  async unirse(
    @ConnectedSocket() client: Socket,
    @MessageBody() cuerpo: { ticketId?: string },
  ): Promise<RespuestaAck> {
    const usuario = client.data.usuario as UsuarioSocket | undefined;
    if (!usuario || !cuerpo?.ticketId) {
      return { ok: false, error: 'Ticket requerido' };
    }
    const ticket = await this.tickets.findOne({
      where: { id: cuerpo.ticketId },
    });
    if (!ticket) return { ok: false, error: 'Ticket no encontrado' };
    if (usuario.rol !== 'admin' && ticket.usuarioId !== usuario.sub) {
      return { ok: false, error: 'Ese ticket no es tuyo' };
    }
    client.join('ticket:' + cuerpo.ticketId);
    return { ok: true, respuesta: null, estado: '' };
  }

  /**
   * Enviar mensaje: validar → difundir previa → guardar → confirmar.
   * La validación manual reemplaza al ValidationPipe (que no cubre WS):
   * mensaje 1..4000, adjuntos ya subidos por HTTP y solo referenciados.
   */
  @SubscribeMessage('mensaje')
  async mensaje(
    @ConnectedSocket() client: Socket,
    @MessageBody() cuerpo: EntradaMensaje,
  ): Promise<RespuestaAck> {
    const usuario = client.data.usuario as UsuarioSocket | undefined;
    const { ticketId, mensaje, imagenes } = cuerpo ?? {};
    if (!usuario) return { ok: false, error: 'Sesión no válida' };
    if (
      !ticketId ||
      typeof mensaje !== 'string' ||
      !mensaje.trim() ||
      mensaje.length > 4000
    ) {
      return { ok: false, error: 'Mensaje inválido' };
    }
    if (!client.rooms.has('ticket:' + ticketId)) {
      return { ok: false, error: 'No estás en este ticket' };
    }

    const ahora = Date.now();
    if (ahora - (this.ultimoMensaje.get(client.id) ?? 0) < MS_ENTRE_MENSAJES) {
      return { ok: false, error: 'Demasiados mensajes seguidos' };
    }
    this.ultimoMensaje.set(client.id, ahora);

    if (
      imagenes &&
      (!Array.isArray(imagenes) ||
        imagenes.length > 4 ||
        !imagenes.every(
          (i) => typeof i?.url === 'string' && i.url.startsWith('/uploads/'),
        ))
    ) {
      return { ok: false, error: 'Adjuntos inválidos' };
    }

    const previa: PreviaRespuesta = {
      id: 'srv-' + ahora + '-' + Math.random().toString(36).slice(2, 8),
      ticketId,
      autorId: usuario.sub,
      autorNombre: usuario.nombre,
      esStaff: usuario.rol === 'admin',
      mensaje,
      imagenes: imagenes?.length ? imagenes : null,
      creadoEn: new Date().toISOString(),
      pendiente: true,
    };
    this.registry.difundirPrevia(ticketId, previa, client.id);

    try {
      const resultado = await this.ticketsService.responder(
        ticketId,
        usuario.sub,
        usuario.nombre,
        usuario.email,
        usuario.rol === 'admin',
        { mensaje, imagenes },
      );
      return { ok: true, respuesta: resultado.respuesta, estado: resultado.estado };
    } catch (error) {
      this.registry.retirarPrevia(ticketId, previa.id);
      return { ok: false, error: (error as Error).message };
    }
  }

  @SubscribeMessage('escribiendo')
  escribir(
    @ConnectedSocket() client: Socket,
    @MessageBody() cuerpo: { ticketId?: string },
  ): void {
    const usuario = client.data.usuario as UsuarioSocket | undefined;
    if (!usuario?.sub || !cuerpo?.ticketId) return;
    if (!client.rooms.has('ticket:' + cuerpo.ticketId)) return;

    const ahora = Date.now();
    if (ahora - (this.ultimaSenal.get(client.id) ?? 0) < MS_ENTRE_SENALES) {
      return;
    }
    this.ultimaSenal.set(client.id, ahora);
    this.registry.escribir(cuerpo.ticketId, usuario.sub, usuario.nombre, client.id);
  }
}
