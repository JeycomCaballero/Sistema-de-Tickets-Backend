import { ClasificadorService } from './clasificador.service';

describe('ClasificadorService — casos del reto', () => {
  let service: ClasificadorService;

  beforeEach(() => {
    delete process.env.GEMINI_API_KEY;
    service = new ClasificadorService();
  });

  it('1a) clara: falla tecnica con la operacion detenida -> falla_tecnica / alta / sin revision', async () => {
    const r = await service.clasificar(
      'El sistema de ventas se cierra al confirmar cualquier pedido. Tenemos todas las cajas paradas y no hay otra forma de registrar pedidos.',
    );
    expect(r.categoria).toBe('falla_tecnica');
    expect(r.prioridad).toBe('alta');
    expect(r.revision).toBe(false);
    expect(r.motivo.trim().length).toBeGreaterThan(0);
    expect(r.fuente).toBe('local');
  });

  it('1b) clara: acceso con alternativa -> acceso / normal / sin revision', async () => {
    const r = await service.clasificar(
      'Cambié de celular y no puedo iniciar sesión. Puedo seguir atendiendo desde el equipo de caja.',
    );
    expect(r.categoria).toBe('acceso');
    expect(r.prioridad).toBe('normal');
    expect(r.revision).toBe(false);
  });

  it('1c) clara fuera de las tres categorias -> otro / normal / sin revision', async () => {
    const r = await service.clasificar(
      '¿Pueden agregar una opción para cambiar el color del reporte?',
    );
    expect(r.categoria).toBe('otro');
    expect(r.prioridad).toBe('normal');
    expect(r.revision).toBe(false);
  });

  it('2) ambigua (aviso sin contexto) -> otro / normal / revision en true', async () => {
    const r = await service.clasificar(
      'Desde el cambio de ayer me sale un aviso y no me deja avanzar. ¿Me ayudan?',
    );
    expect(r.categoria).toBe('otro');
    expect(r.prioridad).toBe('normal');
    expect(r.revision).toBe(true);
    expect(r.motivo).toContain('ambiguo');
  });

  it('3) vacio y solo espacios -> precheck / otro / normal / revision (antes del clasificador)', async () => {
    for (const vacio of ['', '   ']) {
      const r = await service.clasificar(vacio);
      expect(r.categoria).toBe('otro');
      expect(r.prioridad).toBe('normal');
      expect(r.revision).toBe(true);
      expect(r.fuente).toBe('precheck');
      expect(r.motivo).toContain('vacio');
      expect(r.intercambioIa['prompt']).toBeUndefined();
    }
  });

  describe('4) fallo o salida invalida del clasificador (modo en vivo simulado)', () => {
    const respuestaGemini = (objeto: unknown, status = 200) =>
      new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: JSON.stringify(objeto) }] } },
          ],
        }),
        { status },
      );

    let fetchOriginal: typeof fetch;

    beforeEach(() => {
      process.env.GEMINI_API_KEY = 'clave-ficticia-de-prueba';
      fetchOriginal = global.fetch;
    });

    afterEach(() => {
      global.fetch = fetchOriginal;
      delete process.env.GEMINI_API_KEY;
    });

    it('respuesta valida del modelo pasa la validacion -> fuente gemini', async () => {
      const spy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValue(
          respuestaGemini({
            categoria: 'acceso',
            prioridad: 'normal',
            revision: false,
            motivo: 'Reporta un problema para entrar a la cuenta.',
          }),
        );

      const r = await service.clasificar('No puedo entrar a mi cuenta con mi contrasena.');

      expect(spy).toHaveBeenCalledTimes(1);
      expect(r.categoria).toBe('acceso');
      expect(r.prioridad).toBe('normal');
      expect(r.revision).toBe(false);
      expect(r.fuente).toBe('gemini');
    });

    it('categoria fuera de dominio -> salida invalida: error_ia / otro / normal / revision', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValue(
        respuestaGemini({
          categoria: 'ventas',
          prioridad: 'alta',
          revision: false,
          motivo: 'Categoria inventada por el modelo.',
        }),
      );

      const r = await service.clasificar('No puedo entrar a mi cuenta.');

      expect(r.fuente).toBe('error_ia');
      expect(r.categoria).toBe('otro');
      expect(r.prioridad).toBe('normal');
      expect(r.revision).toBe(true);
    });

    it('fallo del modelo CON rescate local -> el motor local clasifica en vez de revisión manual', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValue(respuestaGemini({}, 500));

      const clara = await service.clasificar(
        'Me llegaron dos facturas por la misma compra.',
        { rescateLocal: true },
      );
      expect(clara.fuente).toBe('local');
      expect(clara.categoria).toBe('facturacion');
      expect(clara.revision).toBe(false);
      expect(clara.motivo).toContain('Modelo en vivo no disponible');

      const ambigua = await service.clasificar(
        'Desde el cambio de ayer me sale un aviso y no me deja avanzar.',
        { rescateLocal: true },
      );
      expect(ambigua.fuente).toBe('local');
      expect(ambigua.revision).toBe(true);
      expect(ambigua.motivo).toContain('Modelo en vivo no disponible');
    });

    it('fallo del modelo SIN rescate -> se mantiene el contrato del reto (error_ia)', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValue(respuestaGemini({}, 500));

      const r = await service.clasificar(
        'Me llegaron dos facturas por la misma compra.',
      );
      expect(r.fuente).toBe('error_ia');
      expect(r.categoria).toBe('otro');
      expect(r.revision).toBe(true);
    });
  });
});
