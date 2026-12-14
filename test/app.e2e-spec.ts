import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import request from 'supertest';
import { ClasificadorService } from '../src/modules/clasificador/clasificador.service';
import { LoteController } from '../src/modules/clasificador/lote.controller';
import { EjecucionLote } from '../src/entities/ejecucion-lote.entity';
import { Ticket } from '../src/entities/ticket.entity';
import { Clasificacion } from '../src/entities/clasificacion.entity';
import { Usuario } from '../src/entities/usuario.entity';
import { Sesion } from '../src/entities/sesion.entity';

describe('POST /api/clasificador/lote (e2e)', () => {
  let app: INestApplication;
  let rutaTickets: string;

  const headers = { Authorization: 'Bearer token-simulado' };

  beforeAll(async () => {
    rutaTickets = path.join(os.tmpdir(), `tickets-e2e-${Date.now()}.json`);
    fs.writeFileSync(
      rutaTickets,
      JSON.stringify([
        {
          id: 'E-CLARO',
          texto: 'No puedo iniciar sesión desde mi celular, rechaza mi contraseña.',
        },
        {
          id: 'E-AMBIGUO',
          texto: 'Desde el cambio de ayer me sale un aviso y no me deja avanzar.',
        },
        { id: 'E-VACIO', texto: '   ' },
        {
          id: 'E-FACTURA',
          texto: 'Me cobraron dos veces la suscripción de este mes.',
        },
      ]),
    );
    process.env.TICKETS_PATH = rutaTickets;
    delete process.env.GEMINI_API_KEY;

    const moduleRef = await Test.createTestingModule({
      controllers: [LoteController],
      providers: [
        ClasificadorService,
        Reflector,
        {
          provide: JwtService,
          useValue: {
            verifyAsync: jest.fn(async () => ({
              sub: '00000000-0000-0000-0000-000000000001',
              email: 'admin@demo.com',
              nombre: 'Admin Demo',
              rol: 'admin',
            })),
          },
        },
        {
          provide: ConfigService,
          useValue: { get: (_clave: string) => 'secreto-ficticio' },
        },
        {
          provide: getRepositoryToken(EjecucionLote),
          useValue: {
            create: (x: unknown) => x,
            save: async (x: unknown) => ({
              id: 'uuid-simulado',
              creadoEn: new Date().toISOString(),
              ...(x as object),
            }),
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

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterAll(async () => {
    fs.rmSync(rutaTickets, { force: true });
    delete process.env.TICKETS_PATH;
    await app.close();
  });

  it('sin token responde 401 (guard de JWT activo)', () =>
    request(app.getHttpServer())
      .post('/api/clasificador/lote')
      .expect(401));

  it('casos 1-3 del reto en modo simulacion local, conservando el orden', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/clasificador/lote')
      .set(headers)
      .expect(201);

    expect(res.body.total).toBe(4);
    expect(res.body.resultados.map((r: { id: string }) => r.id)).toEqual([
      'E-CLARO',
      'E-AMBIGUO',
      'E-VACIO',
      'E-FACTURA',
    ]);

    const [claro, ambiguo, vacio] = res.body.resultados;

    expect(claro.categoria).toBe('acceso');
    expect(claro.prioridad).toBe('normal');
    expect(claro.revision).toBe(false);

    expect(ambiguo.categoria).toBe('otro');
    expect(ambiguo.prioridad).toBe('normal');
    expect(ambiguo.revision).toBe(true);

    expect(vacio.categoria).toBe('otro');
    expect(vacio.prioridad).toBe('normal');
    expect(vacio.revision).toBe(true);

    for (const r of res.body.resultados) {
      expect(['acceso', 'facturacion', 'falla_tecnica', 'otro']).toContain(
        r.categoria,
      );
      expect(['alta', 'normal']).toContain(r.prioridad);
      expect(typeof r.revision).toBe('boolean');
      expect(typeof r.motivo).toBe('string');
      expect(r.motivo.trim().length).toBeGreaterThan(0);
    }
  });

  it('caso 4: fallo puntual del clasificador NO aborta el lote (modo en vivo simulado)', async () => {
    process.env.GEMINI_API_KEY = 'clave-ficticia-de-prueba';

    let llamada = 0;
    const respuestaValida = (objeto: Record<string, unknown>) =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify(objeto) }],
              },
            },
          ],
        }),
        { status: 200 },
      );

    const spy = jest
      .spyOn(global, 'fetch')
      .mockImplementation(async () => {
        llamada++;
        if (llamada === 1) {
          throw new Error('boom: modelo caido');
        }
        if (llamada === 2) {
          return respuestaValida({
            categoria: 'otro',
            prioridad: 'normal',
            revision: true,
            motivo: 'Mensaje ambiguo: falta informacion para decidir.',
          });
        }
        return respuestaValida({
          categoria: 'facturacion',
          prioridad: 'normal',
          revision: false,
          motivo: 'Reporta un doble cobro en la suscripcion.',
        });
      });

    try {
      const res = await request(app.getHttpServer())
        .post('/api/clasificador/lote')
        .set(headers)
        .expect(201);

      expect(res.body.total).toBe(4);
      expect(res.body.resultados.map((r: { id: string }) => r.id)).toEqual([
        'E-CLARO',
        'E-AMBIGUO',
        'E-VACIO',
        'E-FACTURA',
      ]);

      expect(res.body.resultados[0].categoria).toBe('otro');
      expect(res.body.resultados[0].prioridad).toBe('normal');
      expect(res.body.resultados[0].revision).toBe(true);
      expect(res.body.resultados[0].motivo).toContain('Fallo o salida invalida');

      expect(res.body.resultados[1].categoria).toBe('otro');
      expect(res.body.resultados[1].revision).toBe(true);
      expect(res.body.resultados[2].revision).toBe(true);
      expect(res.body.resultados[3].categoria).toBe('facturacion');
      expect(res.body.resultados[3].revision).toBe(false);

      expect(llamada).toBe(3);
    } finally {
      spy.mockRestore();
      delete process.env.GEMINI_API_KEY;
    }
  });
});
