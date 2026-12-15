import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Ticket, EstadoTicket, OrigenTicket } from '../../entities/ticket.entity';
import { Clasificacion } from '../../entities/clasificacion.entity';
import { Respuesta, ImagenAdjunta } from '../../entities/respuesta.entity';
import { ClasificadorService } from '../clasificador/clasificador.service';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { ChatRegistry } from '../chat/chat.registry';
import { CrearTicketDto } from './dto/crear-ticket.dto';
import { ActualizarTicketDto } from './dto/actualizar-ticket.dto';
import { ResponderTicketDto } from './dto/responder-ticket.dto';
import { FiltroTicketsDto } from './dto/filtro-tickets.dto';

type ClasificacionPublica = Omit<Clasificacion, 'intercambioIa'>;

function sinIntercambio(clasificaciones?: Clasificacion[]): ClasificacionPublica[] {
  if (!clasificaciones) return [];
  return clasificaciones.map(({ intercambioIa, ...resto }) => resto);
}

@Injectable()
export class TicketsService {
  private readonly logger = new Logger(TicketsService.name);

  constructor(
    @InjectRepository(Ticket)
    private readonly tickets: Repository<Ticket>,
    @InjectRepository(Clasificacion)
    private readonly clasificaciones: Repository<Clasificacion>,
    @InjectRepository(Respuesta)
    private readonly respuestas: Repository<Respuesta>,
    private readonly clasificador: ClasificadorService,
    private readonly notificaciones: NotificacionesService,
    private readonly chat: ChatRegistry,
  ) {}

  async crear(
    usuarioId: string,
    email: string,
    nombre: string,
    dto: CrearTicketDto,
  ) {
    const ticket = await this.tickets.save(
      this.tickets.create({
        titulo: dto.titulo?.trim() || undefined,
        texto: dto.texto,
        usuarioId,
        estado: 'abierto',
        origen: 'usuario',
      }),
    );

    // Flujo de producción: si el modelo vivo falla (cuota, red, salida rara),
    // el motor local rescata la clasificación para no mandar todo a revisión.
    const clasificacion = await this.clasificador.clasificar(dto.texto, {
      rescateLocal: true,
    });

    const guardada = await this.clasificaciones.save(
      this.clasificaciones.create({
        ticketId: ticket.id,
        categoria: clasificacion.categoria,
        prioridad: clasificacion.prioridad,
        revision: clasificacion.revision,
        motivo: clasificacion.motivo,
        fuente: clasificacion.fuente,
        intercambioIa: clasificacion.intercambioIa,
      }),
    );

    const requiereManual =
      clasificacion.prioridad === 'alta' || clasificacion.revision;

    if (requiereManual) {
      await this.tickets.update(ticket.id, { atendidoManual: true });
      ticket.atendidoManual = true;
    }

    void this.notificaciones.avisarProcesando(
      { email, nombre },
      { id: ticket.id, titulo: ticket.titulo, texto: ticket.texto },
    );

    const { intercambioIa, ...clasificacionPublica } = guardada;

    return {
      ticket,
      clasificacion: clasificacionPublica,
      requiereAtencionManual: requiereManual,
    };
  }

  async mios(usuarioId: string) {
    return this.tickets.find({
      where: { usuarioId },
      relations: { clasificaciones: true, respuestas: true },
      order: { creadoEn: 'DESC' },
    }).then((tickets) =>
      tickets.map((ticket) => ({
        ...ticket,
        clasificaciones: sinIntercambio(ticket.clasificaciones),
      })),
    );
  }

  async todos(filtros: FiltroTicketsDto) {
    const qb = this.tickets
      .createQueryBuilder('ticket')
      .leftJoinAndSelect('ticket.clasificaciones', 'clasificacion')
      .leftJoinAndSelect('ticket.usuario', 'usuario')
      .orderBy('ticket.creado_en', 'DESC');

    if (filtros.estado) {
      qb.andWhere('ticket.estado = :estado', { estado: filtros.estado });
    }
    if (filtros.prioridad) {
      qb.andWhere('clasificacion.prioridad = :prioridad', {
        prioridad: filtros.prioridad,
      });
    }
    if (filtros.categoria) {
      qb.andWhere('clasificacion.categoria = :categoria', {
        categoria: filtros.categoria,
      });
    }
    if (filtros.revision === true) {
      qb.andWhere('clasificacion.revision = true');
    }
    if (filtros.origen) {
      qb.andWhere('ticket.origen = :origen', { origen: filtros.origen });
    }
    if (filtros.q) {
      qb.andWhere(
        '(ticket.titulo ILIKE :q OR ticket.texto ILIKE :q OR ticket.id_externo ILIKE :q OR usuario.nombre ILIKE :q OR usuario.email ILIKE :q)',
        { q: '%' + filtros.q + '%' },
      );
    }

    const tickets = await qb.getMany();

    const conteosRespuestas = new Map<string, number>();
    if (tickets.length > 0) {
      const filas = await this.respuestas
        .createQueryBuilder('respuesta')
        .select('respuesta.ticket_id', 'ticketId')
        .addSelect('COUNT(*)', 'total')
        .where('respuesta.ticket_id IN (:...ids)', {
          ids: tickets.map((t) => t.id),
        })
        .groupBy('respuesta.ticket_id')
        .getRawMany<{ ticketId: string; total: string }>();
      for (const fila of filas) {
        conteosRespuestas.set(fila.ticketId, Number(fila.total));
      }
    }

    return tickets.map(({ usuario, ...ticket }) => ({
      ...ticket,
      totalRespuestas: conteosRespuestas.get(ticket.id) ?? 0,
      clasificaciones: sinIntercambio(ticket.clasificaciones),
      cliente: usuario
        ? { nombre: usuario.nombre, email: usuario.email }
        : null,
    }));
  }

  async actualizar(id: string, dto: ActualizarTicketDto) {
    const ticket = await this.tickets.findOne({
      where: { id },
      relations: { usuario: true },
    });
    if (!ticket) throw new NotFoundException('Ticket no encontrado');

    const estadoPrevio = ticket.estado;
    if (dto.estado !== undefined) ticket.estado = dto.estado;
    if (dto.atendidoManual !== undefined) {
      ticket.atendidoManual = dto.atendidoManual;
    }

    const guardado = await this.tickets.save(ticket);

    if (dto.estado !== undefined && dto.estado !== estadoPrevio) {
      this.chat.difundirEstado(id, dto.estado);
      if (dto.estado === 'resuelto' && ticket.usuario) {
        void this.notificaciones.avisarResuelto(
          { email: ticket.usuario.email, nombre: ticket.usuario.nombre },
          { id: ticket.id, titulo: ticket.titulo, texto: ticket.texto },
        );
      }
    }

    return guardado;
  }

  async cerrar(id: string, usuarioId: string, esAdmin: boolean) {
    const ticket = await this.tickets.findOne({
      where: { id },
      relations: { usuario: true },
    });
    if (!ticket) throw new NotFoundException('Ticket no encontrado');

    if (!esAdmin && ticket.usuarioId !== usuarioId) {
      throw new ForbiddenException('Ese ticket no es tuyo');
    }

    ticket.estado = 'resuelto' as EstadoTicket;
    const guardado = await this.tickets.save(ticket);

    this.chat.difundirEstado(id, 'resuelto');
    if (ticket.usuario) {
      void this.notificaciones.avisarResuelto(
        { email: ticket.usuario.email, nombre: ticket.usuario.nombre },
        { id: ticket.id, titulo: ticket.titulo, texto: ticket.texto },
      );
    }

    return guardado;
  }

  /**
   * Fallos de red contra Supabase: solo errores de ESTABLECER la conexión
   * (DNS y conexiones rechazadas/tardías). En esos casos la instrucción no
   * llegó al servidor, así que reintentar no duplica escrituras.
   */
  private esErrorDeRed(error: unknown): boolean {
    const e = error as { code?: string; cause?: { code?: string } };
    const codigo = e?.code ?? e?.cause?.code ?? '';
    return ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ETIMEDOUT'].includes(
      codigo,
    );
  }

  async responder(
    id: string,
    usuarioId: string,
    nombre: string,
    email: string,
    esAdmin: boolean,
    dto: ResponderTicketDto,
  ) {
    // Un fallo de DNS es transitorio: un reintento único con 1,2 s de aire
    // absorbe la mayoría sin que el usuario note el error.
    for (let intento = 0; ; intento++) {
      try {
        return await this.responderUnaVez(id, usuarioId, nombre, esAdmin, dto);
      } catch (error) {
        if (intento >= 1 || !this.esErrorDeRed(error)) throw error;
        const codigo = (error as { code?: string }).code ?? 'red';
        this.logger.warn(
          'Fallo de red al responder (' + codigo + '): reintento una vez.',
        );
        await new Promise((res) => setTimeout(res, 1_200));
      }
    }
  }

  private async responderUnaVez(
    id: string,
    usuarioId: string,
    nombre: string,
    esAdmin: boolean,
    dto: ResponderTicketDto,
  ) {
    const ticket = await this.tickets.findOne({
      where: { id },
      relations: { usuario: true },
    });
    if (!ticket) throw new NotFoundException('Ticket no encontrado');

    if (!esAdmin && ticket.usuarioId !== usuarioId) {
      throw new ForbiddenException('Ese ticket no es tuyo');
    }

    const imagenes: ImagenAdjunta[] | null = dto.imagenes && dto.imagenes.length > 0
      ? dto.imagenes.map((img) => ({
          url: img.url,
          nombre: img.nombre,
          tipo: img.tipo,
          tamano: img.tamano,
        }))
      : null;

    const respuesta = await this.respuestas.save(
      this.respuestas.create({
        ticketId: ticket.id,
        autorId: usuarioId,
        autorNombre: nombre,
        esStaff: esAdmin,
        mensaje: dto.mensaje,
        imagenes,
      }),
    );

    // El mensaje ya está guardado: si el cambio de estado falla por red, se
    // registra y se sigue —el estado se corrige en la siguiente acción—.
    // Perder la respuesta del usuario sería mucho peor que un badge atrasado.
    const estadoPrevio = ticket.estado;
    try {
      if (esAdmin && ticket.estado === 'abierto') {
        ticket.estado = 'en_proceso';
        await this.tickets.save(ticket);
      }
      if (!esAdmin && ticket.estado === 'resuelto') {
        ticket.estado = 'abierto';
        await this.tickets.save(ticket);
      }
    } catch (error) {
      ticket.estado = estadoPrevio;
      this.logger.warn(
        'No se pudo actualizar el estado del ticket ' +
          id +
          ' (' +
          (error as Error).message +
          '): la respuesta ya quedo guardada.',
      );
    }

    if (esAdmin && ticket.usuario) {
      void this.notificaciones.avisarRespondido(
        { email: ticket.usuario.email, nombre: ticket.usuario.nombre },
        { id: ticket.id, titulo: ticket.titulo, texto: ticket.texto },
        dto.mensaje,
      );
    }

    this.chat.difundirMensaje(id, respuesta, ticket.estado);

    return { respuesta, estado: ticket.estado };
  }

  async detalle(id: string, usuarioId: string, esAdmin: boolean) {
    const ticket = await this.tickets.findOne({
      where: { id },
      relations: { clasificaciones: true, respuestas: true, usuario: true },
      order: { respuestas: { creadoEn: 'ASC' } },
    });
    if (!ticket) throw new NotFoundException('Ticket no encontrado');

    if (!esAdmin && ticket.usuarioId !== usuarioId) {
      throw new ForbiddenException('Ese ticket no es tuyo');
    }

    const autor = ticket.usuario
      ? { nombre: ticket.usuario.nombre, email: ticket.usuario.email }
      : null;

    const clasificaciones = esAdmin
      ? ticket.clasificaciones
      : sinIntercambio(ticket.clasificaciones);

    const respuestas = ticket.respuestas
      ? [...ticket.respuestas].sort(
          (a, b) => a.creadoEn.getTime() - b.creadoEn.getTime(),
        )
      : [];

    const { usuario, ...datos } = ticket;
    return { ...datos, autor, clasificaciones, respuestas };
  }

  async estadisticas() {
    const fila = await this.tickets
      .createQueryBuilder('ticket')
      .select('COUNT(*)', 'total')
      .addSelect(`COUNT(*) FILTER (WHERE ticket.estado = 'abierto')`, 'abiertos')
      .addSelect(`COUNT(*) FILTER (WHERE ticket.estado = 'en_proceso')`, 'en_proceso')
      .addSelect(`COUNT(*) FILTER (WHERE ticket.estado = 'resuelto')`, 'resueltos')
      .addSelect(`COUNT(*) FILTER (WHERE ticket.origen = 'lote')`, 'lote')
      .getRawOne<Record<string, string>>();

    const porCategoria = await this.clasificaciones
      .createQueryBuilder('clasificacion')
      .select('clasificacion.categoria', 'categoria')
      .addSelect('COUNT(*)', 'total')
      .groupBy('clasificacion.categoria')
      .getRawMany<{ categoria: string; total: string }>();

    const alta = await this.clasificaciones
      .createQueryBuilder('clasificacion')
      .select('COUNT(*)', 'total')
      .where('clasificacion.prioridad = :p', { p: 'alta' })
      .getRawOne<{ total: string }>();

    const revision = await this.clasificaciones
      .createQueryBuilder('clasificacion')
      .select('COUNT(*)', 'total')
      .where('clasificacion.revision = true')
      .getRawOne<{ total: string }>();

    const categorias: Record<string, number> = {};
    for (const filaCategoria of porCategoria) {
      categorias[filaCategoria.categoria] = Number(filaCategoria.total);
    }

    return {
      total: Number(fila?.total ?? 0),
      abiertos: Number(fila?.abiertos ?? 0),
      enProceso: Number(fila?.en_proceso ?? 0),
      resueltos: Number(fila?.resueltos ?? 0),
      delLote: Number(fila?.lote ?? 0),
      altaPrioridad: Number(alta?.total ?? 0),
      enRevision: Number(revision?.total ?? 0),
      porCategoria: categorias,
    };
  }

  async reporteCsv(filtros: FiltroTicketsDto): Promise<string> {
    const tickets = await this.todos(filtros);
    const encabezado = [
      'id',
      'id_externo',
      'origen',
      'creado_en',
      'estado',
      'categoria',
      'prioridad',
      'revision',
      'cliente',
      'email',
      'titulo',
      'texto',
      'total_respuestas',
    ];
    const escapar = (valor: unknown): string => {
      const s = valor === null || valor === undefined ? '' : String(valor);
      const necesita = /[",\n\r]/.test(s);
      const limpio = s.replace(/"/g, '""');
      return necesita ? `"${limpio}"` : limpio;
    };
    const filas = tickets.map((t) => {
      const c = t.clasificaciones?.[0];
      return [
        t.id,
        t.idExterno ?? '',
        t.origen,
        new Date(t.creadoEn).toISOString(),
        t.estado,
        c?.categoria ?? '',
        c?.prioridad ?? '',
        c?.revision ? 'si' : 'no',
        t.cliente?.nombre ?? '',
        t.cliente?.email ?? '',
        t.titulo ?? '',
        t.texto,
        t.totalRespuestas ?? 0,
      ].map(escapar).join(',');
    });
    return [encabezado.join(','), ...filas].join('\r\n');
  }
}
