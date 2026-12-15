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
import { In, Repository } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import * as XLSX from 'xlsx';
import {
  EjecucionLote,
  ResultadoTicketLote,
} from '../../entities/ejecucion-lote.entity';
import { Ticket } from '../../entities/ticket.entity';
import { Clasificacion } from '../../entities/clasificacion.entity';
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

interface EntradaNormalizada {
  indice: number;
  id: string;
  texto: string;
  idOriginal?: string;
  idReasignado?: string;
}

const LIMITE_ARCHIVO = 2 * 1024 * 1024;

/**
 * Lote del reto: lee tickets.json (o un .json/.xlsx subido) y devuelve un
 * resultado por ticket en el MISMO orden de entrada.
 *
 * Pipeline: normalizar id/texto -> depurar ids repetidos dentro del archivo ->
 * reasignar los ids que ya existen en la base -> clasificar -> guardar ticket
 * y clasificación -> resumir totales. Cada ticket va en su propio try/catch:
 * un fallo puntual del clasificador no tumba el resto del lote (regla 4 del reto).
 *
 * Este flujo NO usa el rescate local: ante un fallo del modelo debe entregar
 * la salida estricta del PDF (otro / normal / revisión true, fuente error_ia),
 * porque es la salida que se evalúa. El rescate solo vive en los flujos de
 * producción (crear ticket y analizar).
 */
@Controller('clasificador')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class LoteController {
  constructor(
    private readonly clasificador: ClasificadorService,
    @InjectRepository(EjecucionLote)
    private readonly ejecuciones: Repository<EjecucionLote>,
    @InjectRepository(Ticket)
    private readonly tickets: Repository<Ticket>,
    @InjectRepository(Clasificacion)
    private readonly clasificaciones: Repository<Clasificacion>,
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

  private normalizar(entradas: TicketEntrada[]): EntradaNormalizada[] {
    return entradas.map((entrada, i) => {
      const id =
        entrada && entrada.id !== undefined && entrada.id !== null
          ? String(entrada.id).trim() || String(i + 1)
          : String(i + 1);
      const textoBruto =
        entrada?.texto ?? entrada?.descripcion ?? entrada?.contenido ?? entrada?.mensaje;
      const texto =
        typeof textoBruto === 'string' ? textoBruto : String(textoBruto ?? '');
      return { indice: i, id, texto };
    });
  }

  private depurarDuplicadosEnArchivo(
    normalizadas: EntradaNormalizada[],
  ): {
    validas: EntradaNormalizada[];
    invalidadas: { entrada: EntradaNormalizada; motivo: string }[];
  } {
    const grupos = new Map<string, EntradaNormalizada[]>();
    for (const e of normalizadas) {
      const arr = grupos.get(e.id) ?? [];
      arr.push(e);
      grupos.set(e.id, arr);
    }

    const elegidas = new Set<EntradaNormalizada>();
    for (const arr of grupos.values()) {
      if (arr.length === 1) {
        elegidas.add(arr[0]);
        continue;
      }
      const mejor =
        arr.find((e) => e.texto.trim().length > 0) ?? arr[0];
      elegidas.add(mejor);
    }

    const validas: EntradaNormalizada[] = [];
    const invalidadas: { entrada: EntradaNormalizada; motivo: string }[] = [];
    for (const e of normalizadas) {
      if (elegidas.has(e)) {
        validas.push(e);
      } else {
        invalidadas.push({
          entrada: e,
          motivo:
            'ID duplicado dentro del archivo: se procesa solo la entrada valida y se ignoran las demas.',
        });
      }
    }
    return { validas, invalidadas };
  }

  private async reasignarDuplicadosVsDb(
    validas: EntradaNormalizada[],
  ): Promise<{ reasignadas: EntradaNormalizada[]; totalReasignados: number }> {
    const ids = validas.map((v) => v.id);
    if (ids.length === 0) return { reasignadas: [], totalReasignados: 0 };

    const existentes = await this.tickets.find({
      where: { origen: 'lote', idExterno: In(ids) },
      select: { idExterno: true },
    });
    const enDb = new Set(existentes.map((t) => t.idExterno));
    const usadosEnBatch = new Set(validas.map((v) => v.id));

    let reasignados = 0;
    for (const entrada of validas) {
      if (!enDb.has(entrada.id)) continue;
      const original = entrada.id;
      let n = 2;
      let candidato = `${original}-R${n}`;
      while (enDb.has(candidato) || usadosEnBatch.has(candidato)) {
        n += 1;
        candidato = `${original}-R${n}`;
      }
      entrada.idOriginal = original;
      entrada.idReasignado = candidato;
      entrada.id = candidato;
      usadosEnBatch.add(candidato);
      reasignados += 1;
    }
    return { reasignadas: validas, totalReasignados: reasignados };
  }

  private async clasificarLote(
    entradas: TicketEntrada[],
    nombreArchivo?: string,
  ) {
    const inicio = Date.now();
    const normalizadas = this.normalizar(entradas);

    const { validas, invalidadas } =
      this.depurarDuplicadosEnArchivo(normalizadas);

    const { totalReasignados } = await this.reasignarDuplicadosVsDb(validas);

    const resultados: (ResultadoTicketLote & { indice: number })[] = [];

    for (const entrada of validas) {
      const t0 = Date.now();
      try {
        // Sin rescate local: aquí manda el contrato del reto.
        const resultado = await this.clasificador.clasificar(entrada.texto);
        const requiereManual =
          resultado.prioridad === 'alta' || resultado.revision;

        // El lote crea tickets en la cola del área correspondiente: la
        // clasificación enruta (y marca atención manual cuando hace falta
        // una persona), no resuelve — el equipo de soporte los atiende.
        const ticket = await this.tickets.save(
          this.tickets.create({
            texto: entrada.texto,
            estado: 'abierto',
            origen: 'lote',
            idExterno: entrada.id,
            atendidoManual: requiereManual,
          }),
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

        resultados.push({
          indice: entrada.indice,
          id: entrada.id,
          categoria: resultado.categoria,
          prioridad: resultado.prioridad,
          revision: resultado.revision,
          motivo: resultado.motivo,
          fuente: resultado.fuente,
          ms: Date.now() - t0,
          ticketId: ticket.id,
          idOriginal: entrada.idOriginal,
          idReasignado: entrada.idReasignado,
        });
      } catch {
        resultados.push({
          indice: entrada.indice,
          id: entrada.id,
          categoria: 'otro',
          prioridad: 'normal',
          revision: true,
          motivo:
            'Fallo del clasificador: se marca para revision humana segun la regla del reto.',
          fuente: 'error_ia',
          ms: Date.now() - t0,
          idOriginal: entrada.idOriginal,
          idReasignado: entrada.idReasignado,
        });
      }
    }

    for (const { entrada, motivo } of invalidadas) {
      resultados.push({
        indice: entrada.indice,
        id: entrada.id,
        categoria: '',
        prioridad: '',
        revision: true,
        motivo,
        fuente: 'invalidado',
        ms: 0,
        invalidado: true,
        motivoInvalidacion: motivo,
      });
    }

    resultados.sort((a, b) => a.indice - b.indice);
    const limpios = resultados.map(({ indice, ...resto }) => resto);

    const totalAlta = limpios.filter(
      (r) => !r.invalidado && r.prioridad === 'alta',
    ).length;
    const totalRevision = limpios.filter((r) => r.revision).length;

    const ejecucion = await this.ejecuciones.save(
      this.ejecuciones.create({
        total: limpios.length,
        totalAlta,
        totalRevision,
        totalInvalidados: invalidadas.length,
        totalReasignados,
        resultados: limpios,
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
      totalInvalidados: ejecucion.totalInvalidados,
      totalReasignados: ejecucion.totalReasignados,
      duracionMs: ejecucion.duracionMs,
      nombreArchivo: ejecucion.nombreArchivo,
      resultados: limpios,
    };
  }
}
