import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ClasificadorService } from './clasificador.service';
import { LoteController } from './lote.controller';
import { Ticket } from '../tickets/entities/ticket.entity';
import { Clasificacion } from '../tickets/entities/clasificacion.entity';

describe('LoteController — pipeline del reto', () => {
  let controller: LoteController;
  let rutaTickets: string;
  const ticketsGuardados: unknown[] = [];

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
    ticketsGuardados.length = 0;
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
          provide: getRepositoryToken(Ticket),
          useValue: {
            create: (x: unknown) => x,
            save: async (x: unknown) => ({ id: 'uuid-local', ...x }),
          },
        },
        {
          provide: getRepositoryToken(Clasificacion),
          useValue: {
            create: (x: unknown) => x,
            save: async (x: unknown) => x,
          },
        },
      ],
    }).compile();

    controller = moduleRef.get(LoteController);
    delete process.env.GEMINI_API_KEY;
  });

  it('devuelve un resultado por ticket conservando el orden de entrada', async () => {
    const resultados = await controller.procesarLote();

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
    const resultados = await controller.procesarLote();
    const t02 = resultados.find((r) => r.id === 'T02');

    expect(t02).toBeDefined();
    expect(t02?.revision).toBe(true);
    expect(t02?.categoria).toBe('otro');
  });

  it('un fallo puntual del clasificador NO aborta el lote (regla del reto)', async () => {
    const interno = controller as unknown as { clasificador: ClasificadorService };
    const spy = jest
      .spyOn(interno.clasificador, 'clasificar')
      .mockRejectedValueOnce(new Error('boom: el clasificador exploto'));

    const resultados = await controller.procesarLote();

    expect(spy).toHaveBeenCalled();
    expect(resultados).toHaveLength(3);
    expect(resultados.map((r) => r.id)).toEqual(['T01', 'T02', 'T03']);

    const t01 = resultados[0]!;
    expect(t01.categoria).toBe('otro');
    expect(t01.prioridad).toBe('normal');
    expect(t01.revision).toBe(true);
    expect(t01.motivo).toContain('Fallo del clasificador');

    const t03 = resultados[2]!;
    expect(t03.categoria).toBe('facturacion');
    expect(t03.revision).toBe(false);
  });
});
