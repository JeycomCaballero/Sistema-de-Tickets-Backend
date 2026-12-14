import {
  BadRequestException,
  Controller,
  Get,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import * as XLSX from 'xlsx';
import {
  EjecucionLote,
  ResultadoTicketLote,
} from '../../entities/ejecucion-lote.entity';
import { ClasificadorService } from './clasificador.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { apiError } from '../../common/utils/api-error';
import { ErrorCodes } from '../../common/constants/error-codes';

export interface TicketEntrada {
  id?: string | number;
  texto?: string;
  descripcion?: string;
  contenido?: string;
  mensaje?: string;
}

interface ArchivoSubido {
  originalname: string;
  buffer: Buffer;
  size: number;
}

const LIMITE_ARCHIVO = 2 * 1024 * 1024;

@Controller('clasificador')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class LoteController {
  constructor(
    private readonly clasificador: ClasificadorService,
    @InjectRepository(EjecucionLote)
    private readonly ejecuciones: Repository<EjecucionLote>,
  ) {}

  @Post('lote')
  async procesarLote() {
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
    const entradas = this.validarLista(crudo, 'tickets.json');
    return this.clasificarLote(entradas);
  }

  @Post('lote/archivo')
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: LIMITE_ARCHIVO } }))
  async procesarArchivo(@UploadedFile() archivo?: ArchivoSubido) {
    if (!archivo || !archivo.buffer || archivo.size === 0) {
      throw new BadRequestException(
        'Sube un archivo .json o .xlsx con la lista de tickets.',
      );
    }

    const nombre = (archivo.originalname ?? '').toLowerCase();
    let entradas: TicketEntrada[];

    if (nombre.endsWith('.json')) {
      entradas = this.leerJson(archivo.buffer);
    } else if (nombre.endsWith('.xlsx') || nombre.endsWith('.xls')) {
      entradas = this.leerExcel(archivo.buffer);
    } else {
      throw new BadRequestException(
        'Formato no soportado: usa un archivo .json o .xlsx.',
      );
    }

    return this.clasificarLote(entradas, archivo.originalname);
  }

  @Get('lote/ultimo')
  async ultimo() {
    const ejecucion = await this.ejecuciones
      .createQueryBuilder('ejecucion')
      .orderBy('ejecucion.creado_en', 'DESC')
      .getOne();
    if (!ejecucion) {
      throw apiError(
        404,
        ErrorCodes.LOTE_NO_DISPONIBLE,
        'Todavia no se ha ejecutado ningun lote',
      );
    }
    return ejecucion;
  }

  private leerJson(buffer: Buffer): TicketEntrada[] {
    let crudo: unknown;
    try {
      crudo = JSON.parse(buffer.toString('utf-8'));
    } catch {
      throw new BadRequestException(
        'El .json subido no es un JSON valido. Revisa que este bien guardado.',
      );
    }
    return this.validarLista(crudo, 'El archivo subido');
  }

  private leerExcel(buffer: Buffer): TicketEntrada[] {
    let hoja: XLSX.WorkSheet | undefined;
    try {
      const libro = XLSX.read(buffer, { type: 'buffer' });
      hoja = libro.Sheets[libro.SheetNames[0]];
    } catch {
      throw new BadRequestException(
        'No pudimos leer el Excel. Guarda de nuevo el archivo e intentalo otra vez.',
      );
    }
    if (!hoja) {
      throw new BadRequestException('El Excel no tiene hojas con datos.');
    }

    const filas = XLSX.utils.sheet_to_json<Record<string, unknown>>(hoja, {
      defval: '',
    });

    const entradas: TicketEntrada[] = filas.map((fila) => {
      const claves: Record<string, unknown> = {};
      for (const [clave, valor] of Object.entries(fila)) {
        claves[clave.toLowerCase().trim()] = valor;
      }
      return {
        id: (claves.id ?? claves.ticket) as TicketEntrada['id'],
        texto: (claves.texto ??
          claves.mensaje ??
          claves.descripcion ??
          claves.contenido) as TicketEntrada['texto'],
      };
    });

    return this.validarLista(entradas, 'El Excel subido');
  }

  private validarLista(crudo: unknown, origen: string): TicketEntrada[] {
    if (!Array.isArray(crudo)) {
      throw new BadRequestException(
        origen + ' debe ser una lista de tickets, con id y texto.',
      );
    }
    return crudo as TicketEntrada[];
  }

  private async clasificarLote(
    entradas: TicketEntrada[],
    nombreArchivo?: string,
  ) {
    const resultados: ResultadoTicketLote[] = [];
    const inicio = Date.now();

    for (const [indice, entrada] of entradas.entries()) {
      const id =
        entrada && entrada.id !== undefined && entrada.id !== null
          ? String(entrada.id)
          : String(indice + 1);

      const textoBruto =
        entrada?.texto ?? entrada?.descripcion ?? entrada?.contenido ?? entrada?.mensaje;
      const texto =
        typeof textoBruto === 'string' ? textoBruto : String(textoBruto ?? '');

      const t0 = Date.now();
      try {
        const resultado = await this.clasificador.clasificar(texto);
        resultados.push({
          id,
          categoria: resultado.categoria,
          prioridad: resultado.prioridad,
          revision: resultado.revision,
          motivo: resultado.motivo,
          fuente: resultado.fuente,
          ms: Date.now() - t0,
        });
      } catch {
        resultados.push({
          id,
          categoria: 'otro',
          prioridad: 'normal',
          revision: true,
          motivo: 'Fallo del clasificador: se marca para revision humana segun la regla del reto.',
          fuente: 'error_ia',
          ms: Date.now() - t0,
        });
      }
    }

    const ejecucion = await this.ejecuciones.save(
      this.ejecuciones.create({
        total: resultados.length,
        totalAlta: resultados.filter((r) => r.prioridad === 'alta').length,
        totalRevision: resultados.filter((r) => r.revision).length,
        resultados,
        duracionMs: Date.now() - inicio,
        nombreArchivo: nombreArchivo ?? null,
      }),
    );

    return {
      id: ejecucion.id,
      creadoEn: ejecucion.creadoEn,
      total: ejecucion.total,
      totalAlta: ejecucion.totalAlta,
      totalRevision: ejecucion.totalRevision,
      duracionMs: ejecucion.duracionMs,
      nombreArchivo: ejecucion.nombreArchivo,
      resultados,
    };
  }
}
