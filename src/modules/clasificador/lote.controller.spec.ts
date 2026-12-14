import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ClasificadorService } from './clasificador.service';
import { LoteController } from './lote.controller';
import { EjecucionLote } from '../../entities/ejecucion-lote.entity';
import { Ticket } from '../../entities/ticket.entity';
import { Clasificacion } from '../../entities/clasificacion.entity';
import { Usuario } from '../../entities/usuario.entity';
import { Sesion } from '../../entities/sesion.entity';

describe('LoteController — pipeline del reto', () => {
  let controller: LoteController;
  let rutaTickets: string;

  beforeAll(() => {
    rutaTickets = path.join(os.tmpdir(), `tickets-reto-${Date.now()}.json`);
    fs.writeFileSync(
      rutaTickets,
      JSON.stringify([
        { id: 'T01', texto: 'No puedo iniciar sesión, rechaza mi contraseña.' },
        { id: 'T02', texto: '   ' },
        { id: 'T03', texto: 'Me cobraron dos veces la suscripción.' },
      ]),
    );
    process.env.TICKETS_PATH = rutaTickets;
  });

  afterAll(() => {
    fs.rmSync(rutaTickets, { force: true });
    delete process.env.TICKETS_PATH;
  });

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [LoteController],
      providers: [
        ClasificadorService,
        Reflector,
        {
          provide: JwtService,
          useValue: { verifyAsync: jest.fn(async () => ({ rol: 'admin' })) },
        },
        {
          provide: ConfigService,
          useValue: { get: (_clave: string) => 'secreto-ficticio' },
        },
        {
          provide: getRepositoryToken(EjecucionLote),
          useValue: {
            create: (x: unknown) => x,
            save: async (x: unknown) => ({ id: 'uuid-local', ...(x as object) }),
            findOne: async () => null,
          },
        },
        {
          provide: getRepositoryToken(Ticket),
          useValue: {
            create: (x: unknown) => x,
            save: async (x: unknown) => ({
              id: 'ticket-' + Math.random().toString(36).slice(2, 8),
              ...(x as object),
            }),
            find: async () => [],
          },
        },
        {
          provide: getRepositoryToken(Clasificacion),
          useValue: {
            create: (x: unknown) => x,
            save: async (x: unknown) => x,
          },
        },
        {
          provide: getRepositoryToken(Usuario),
          useValue: { createQueryBuilder: () => { throw new Error('no usado'); } },
        },
        {
          provide: getRepositoryToken(Sesion),
          useValue: { createQueryBuilder: () => { throw new Error('no usado'); } },
        },
      ],
    }).compile();

    controller = moduleRef.get(LoteController);
    delete process.env.GEMINI_API_KEY;
  });

  it('devuelve un resultado por ticket conservando el orden de entrada', async () => {
    const ejecucion = await controller.procesarLote();
    const resultados = ejecucion.resultados;

    expect(resultados).toHaveLength(3);
    expect(resultados.map((r) => r.id)).toEqual(['T01', 'T02', 'T03']);
    for (const r of resultados) {
      expect(['acceso', 'facturacion', 'falla_tecnica', 'otro']).toContain(r.categoria);
      expect(['alta', 'normal']).toContain(r.prioridad);
      expect(typeof r.revision).toBe('boolean');
      expect(r.motivo.trim().length).toBeGreaterThan(0);
    }
  });

  it('el texto vacio del lote se resuelve ANTES del clasificador (precheck)', async () => {
    const ejecucion = await controller.procesarLote();
    const t02 = ejecucion.resultados.find((r) => r.id === 'T02');

    expect(t02).toBeDefined();
    expect(t02?.revision).toBe(true);
    expect(t02?.categoria).toBe('otro');
    expect(t02?.fuente).toBe('precheck');
  });

  it('un fallo puntual del clasificador NO aborta el lote (regla del reto)', async () => {
    const interno = controller as unknown as { clasificador: ClasificadorService };
    const spy = jest
      .spyOn(interno.clasificador, 'clasificar')
      .mockRejectedValueOnce(new Error('boom: el clasificador exploto'));

    const ejecucion = await controller.procesarLote();
    const resultados = ejecucion.resultados;

    expect(spy).toHaveBeenCalled();
    expect(resultados).toHaveLength(3);
    expect(resultados.map((r) => r.id)).toEqual(['T01', 'T02', 'T03']);

    const t01 = resultados[0]!;
    expect(t01.categoria).toBe('otro');
    expect(t01.prioridad).toBe('normal');
    expect(t01.revision).toBe(true);
    expect(t01.motivo).toContain('Fallo del clasificador');
    expect(t01.fuente).toBe('error_ia');

    const t03 = resultados[2]!;
    expect(t03.categoria).toBe('facturacion');
    expect(t03.revision).toBe(false);
  });

  it('resume la ejecucion: total, alta y revision cuadran con los resultados', async () => {
    const ejecucion = await controller.procesarLote();

    expect(ejecucion.total).toBe(3);
    expect(ejecucion.totalRevision).toBe(
      ejecucion.resultados.filter((r) => r.revision).length,
    );
    expect(ejecucion.totalAlta).toBe(
      ejecucion.resultados.filter((r) => r.prioridad === 'alta').length,
    );
  });
});
