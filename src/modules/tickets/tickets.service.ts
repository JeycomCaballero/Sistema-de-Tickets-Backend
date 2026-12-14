import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Ticket, EstadoTicket } from '../../entities/ticket.entity';
import { Clasificacion } from '../../entities/clasificacion.entity';
import { Respuesta } from '../../entities/respuesta.entity';
import { ClasificadorService } from '../clasificador/clasificador.service';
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
  constructor(
    @InjectRepository(Ticket)
    private readonly tickets: Repository<Ticket>,
    @InjectRepository(Clasificacion)
    private readonly clasificaciones: Repository<Clasificacion>,
    @InjectRepository(Respuesta)
    private readonly respuestas: Repository<Respuesta>,
    private readonly clasificador: ClasificadorService,
  ) {}

  async crear(usuarioId: string, dto: CrearTicketDto) {
    const ticket = await this.tickets.save(
      this.tickets.create({
        titulo: dto.titulo?.trim() || undefined,
        texto: dto.texto,
        usuarioId,
        estado: 'abierto',
      }),
    );

    const clasificacion = await this.clasificador.clasificar(dto.texto);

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
    if (filtros.q) {
      qb.andWhere(
        '(ticket.titulo ILIKE :q OR ticket.texto ILIKE :q OR usuario.nombre ILIKE :q OR usuario.email ILIKE :q)',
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
    const ticket = await this.tickets.findOne({ where: { id } });
    if (!ticket) throw new NotFoundException('Ticket no encontrado');

    if (dto.estado !== undefined) ticket.estado = dto.estado;
    if (dto.atendidoManual !== undefined) {
      ticket.atendidoManual = dto.atendidoManual;
    }

    return this.tickets.save(ticket);
  }

  async cerrar(id: string, usuarioId: string, esAdmin: boolean) {
    const ticket = await this.tickets.findOne({ where: { id } });
    if (!ticket) throw new NotFoundException('Ticket no encontrado');

    if (!esAdmin && ticket.usuarioId !== usuarioId) {
      throw new ForbiddenException('Ese ticket no es tuyo');
    }

    ticket.estado = 'resuelto' as EstadoTicket;
    return this.tickets.save(ticket);
  }

  async responder(
    id: string,
    usuarioId: string,
    nombre: string,
    esAdmin: boolean,
    dto: ResponderTicketDto,
  ) {
    const ticket = await this.tickets.findOne({ where: { id } });
    if (!ticket) throw new NotFoundException('Ticket no encontrado');

    if (!esAdmin && ticket.usuarioId !== usuarioId) {
      throw new ForbiddenException('Ese ticket no es tuyo');
    }

    const respuesta = await this.respuestas.save(
      this.respuestas.create({
        ticketId: ticket.id,
        autorId: usuarioId,
        autorNombre: nombre,
        esStaff: esAdmin,
        mensaje: dto.mensaje,
      }),
    );

    if (esAdmin && ticket.estado === 'abierto') {
      ticket.estado = 'en_proceso';
      await this.tickets.save(ticket);
    }
    if (!esAdmin && ticket.estado === 'resuelto') {
      ticket.estado = 'abierto';
      await this.tickets.save(ticket);
    }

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
      altaPrioridad: Number(alta?.total ?? 0),
      enRevision: Number(revision?.total ?? 0),
      porCategoria: categorias,
    };
  }
}
