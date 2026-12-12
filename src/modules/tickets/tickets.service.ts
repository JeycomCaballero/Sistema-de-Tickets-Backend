import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Ticket } from './entities/ticket.entity';
import { Clasificacion } from './entities/clasificacion.entity';
import { ClasificadorService } from '../clasificador/clasificador.service';
import { CrearTicketDto } from './dto/crear-ticket.dto';
import { ActualizarTicketDto } from './dto/actualizar-ticket.dto';

@Injectable()
export class TicketsService {
  constructor(
    @InjectRepository(Ticket)
    private readonly tickets: Repository<Ticket>,
    @InjectRepository(Clasificacion)
    private readonly clasificaciones: Repository<Clasificacion>,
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

    return {
      ticket,
      clasificacion: guardada,
      requiereAtencionManual: requiereManual,
    };
  }

  async mios(usuarioId: string) {
    return this.tickets.find({
      where: { usuarioId },
      relations: { clasificaciones: true },
      order: { creadoEn: 'DESC' },
    });
  }

  async todos(filtros?: {
    estado?: string;
    prioridad?: string;
    revision?: boolean;
  }) {
    const qb = this.tickets
      .createQueryBuilder('ticket')
      .leftJoinAndSelect('ticket.clasificaciones', 'clasificacion')
      .orderBy('ticket.creado_en', 'DESC');

    if (filtros?.estado) {
      qb.andWhere('ticket.estado = :estado', { estado: filtros.estado });
    }
    if (filtros?.prioridad) {
      qb.andWhere('clasificacion.prioridad = :prioridad', {
        prioridad: filtros.prioridad,
      });
    }
    if (filtros?.revision === true) {
      qb.andWhere('clasificacion.revision = true');
    }

    return qb.getMany();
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

  async detalle(id: string, usuarioId: string, esAdmin: boolean) {
    const ticket = await this.tickets.findOne({
      where: { id },
      relations: { clasificaciones: true },
    });
    if (!ticket) throw new NotFoundException('Ticket no encontrado');

    if (!esAdmin && ticket.usuarioId !== usuarioId) {
      throw new ForbiddenException('Ese ticket no es tuyo');
    }
    return ticket;
  }
}
