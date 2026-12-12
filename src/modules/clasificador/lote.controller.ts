import {
  BadRequestException,
  Controller,
  Post,
  UseGuards,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import { Ticket } from '../tickets/entities/ticket.entity';
import { Clasificacion } from '../tickets/entities/clasificacion.entity';
import {
  ClasificadorService,
  ClasificacionResultado,
} from './clasificador.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';

export interface TicketEntrada {
  id?: string | number;
  texto?: string;
  descripcion?: string;
  contenido?: string;
  mensaje?: string;
}

export interface ResultadoTicket {
  id: string;
  categoria: 'acceso' | 'facturacion' | 'falla_tecnica' | 'otro';
  prioridad: 'alta' | 'normal';
  revision: boolean;
  motivo: string;
}

@Controller('clasificador')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class LoteController {
  constructor(
    private readonly clasificador: ClasificadorService,
    @InjectRepository(Ticket)
    private readonly tickets: Repository<Ticket>,
    @InjectRepository(Clasificacion)
    private readonly clasificaciones: Repository<Clasificacion>,
  ) {}

  @Post('lote')
  async procesarLote(): Promise<ResultadoTicket[]> {
    const ruta = path.resolve(
      process.cwd(),
      process.env.TICKETS_PATH ?? 'tickets.json',
    );

    if (!fs.existsSync(ruta)) {
      throw new BadRequestException(
        'No se encontro tickets.json en ' + ruta + '. Coloca el archivo del reto en la raiz del Back.',
      );
    }

    let crudo: unknown;
    try {
      crudo = JSON.parse(fs.readFileSync(ruta, 'utf-8'));
    } catch {
      throw new BadRequestException('tickets.json no es un JSON valido');
    }
    if (!Array.isArray(crudo)) {
      throw new BadRequestException('tickets.json debe ser un arreglo de tickets');
    }

    const resultados: ResultadoTicket[] = [];
    const entradas = crudo as TicketEntrada[];

    for (const [indice, entrada] of entradas.entries()) {
      const id =
        entrada && entrada.id !== undefined && entrada.id !== null
          ? String(entrada.id)
          : String(indice + 1);

      const textoBruto =
        entrada?.texto ?? entrada?.descripcion ?? entrada?.contenido ?? entrada?.mensaje;
      const texto =
        typeof textoBruto === 'string' ? textoBruto : String(textoBruto ?? '');

      try {
        const resultado = await this.clasificador.clasificar(texto);
        resultados.push({
          id,
          categoria: resultado.categoria,
          prioridad: resultado.prioridad,
          revision: resultado.revision,
          motivo: resultado.motivo,
        });

        await this.persistir(id, texto, resultado).catch(() => undefined);
      } catch {
        resultados.push({
          id,
          categoria: 'otro',
          prioridad: 'normal',
          revision: true,
          motivo: 'Fallo del clasificador: se marca para revision humana segun la regla del reto.',
        });
      }
    }

    return resultados;
  }

  private async persistir(
    idExterno: string,
    texto: string,
    resultado: ClasificacionResultado,
  ): Promise<void> {
    const ticket = await this.tickets.save(
      this.tickets.create({ titulo: 'Lote ' + idExterno, texto }),
    );

    await this.clasificaciones.save(
      this.clasificaciones.create({
        ticketId: ticket.id,
        categoria: resultado.categoria,
        prioridad: resultado.prioridad,
        revision: resultado.revision,
        motivo: resultado.motivo,
        fuente: resultado.fuente,
        intercambioIa: resultado.intercambioIa,
      }),
    );
  }
}
