import type { Server } from 'socket.io';
import { ChatGateway } from './chat.gateway';
import { ChatRegistry } from './chat.registry';

/**
 * El gateway se prueba directo con un socket falso: la valía de estas pruebas
 * está en las reglas (acceso, validación, anti-ráfaga, retirada de previas),
 * no en el transporte, que es librería probada.
 */

const usuario = { sub: 'u-1', sid: 's-1', email: 'a@b.c', nombre: 'Ana', rol: 'user' };

function socketFalso() {
  const socket = {
    id: 'sock-1',
    data: {} as Record<string, unknown>,
    rooms: new Set<string>(),
    handshake: { auth: {}, query: {} },
    join: (sala: string) => {
      socket.rooms.add(sala);
    },
    disconnect: jest.fn(),
  };
  return socket;
}

/** Socket ya autenticado y dentro de la sala del ticket t-1. */
function conectado() {
  const cliente = socketFalso();
  cliente.data.usuario = usuario;
  cliente.rooms.add('ticket:t-1');
  return cliente;
}

function crearGateway(estadoResponder: 'ok' | 'fallo') {
  const registro = new ChatRegistry();
  const servidor = {
    to: () => servidor,
    except: () => servidor,
    emit: jest.fn(),
    use: jest.fn(),
  } as unknown as Server;
  registro.registrar(servidor);

  const responder =
    estadoResponder === 'ok'
      ? jest.fn().mockResolvedValue({
          respuesta: { id: 'real-1', mensaje: 'hola' },
          estado: 'en_proceso',
        })
      : jest.fn().mockRejectedValue(new Error('base caida'));

  const gateway = new ChatGateway(
    {
      verifyAsync: async (token: string) => {
        if (token === 'valido') return usuario;
        throw new Error('token malo');
      },
    } as never,
    { get: () => 'secreto' } as never,
    registro,
    { responder } as never,
    {
      findOne: jest.fn().mockImplementation(({ where }) =>
        Promise.resolve(
          where.id === 't-1'
            ? { id: 't-1', usuarioId: 'u-1' }
            : { id: 't-ajeno', usuarioId: 'otro' },
        ),
      ),
    } as never,
    {
      createQueryBuilder: () => {
        const paso = {
          innerJoin: () => paso,
          where: () => paso,
          andWhere: () => paso,
          getExists: async () => true,
        };
        return paso;
      },
    } as never,
    {} as never,
  );
  (gateway as unknown as { server: Server }).server = servidor;
  return { gateway, servidor, responder };
}

/** El middleware de autenticación que afterInit registra en el servidor. */
function middlewareDe(gateway: ChatGateway) {
  gateway.afterInit();
  const servidor = (gateway as unknown as { server: { use: jest.Mock } })
    .server;
  return servidor.use.mock.calls[0][0] as (
    socket: ReturnType<typeof socketFalso>,
    siguiente: (error?: Error) => void,
  ) => Promise<void>;
}

describe('ChatGateway — reglas del chat en vivo', () => {
  it('apretón de manos sin token: rechazado ANTES de que exista conexión', async () => {
    const { gateway } = crearGateway('ok');
    const middleware = middlewareDe(gateway);
    const cliente = socketFalso();
    const siguiente = jest.fn();

    await middleware(cliente, siguiente);

    expect(siguiente).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'La sesión ya no es válida' }),
    );
    expect(cliente.data.usuario).toBeUndefined();
  });

  it('apretón de manos con token válido: entra con su usuario', async () => {
    const { gateway } = crearGateway('ok');
    const middleware = middlewareDe(gateway);
    const cliente = socketFalso();
    cliente.handshake.auth.token = 'valido';
    const siguiente = jest.fn();

    await middleware(cliente, siguiente);

    expect(siguiente).toHaveBeenCalledWith();
    expect(cliente.data.usuario).toEqual(usuario);
  });

  it('handleConnection sin usuario (red de seguridad) corta la conexión', () => {
    const { gateway } = crearGateway('ok');
    const cliente = socketFalso();
    gateway.handleConnection(cliente as never);
    expect(cliente.disconnect).toHaveBeenCalledWith(true);
  });

  it('unirse a un ticket ajeno se rechaza; al propio entra a la sala', async () => {
    const { gateway } = crearGateway('ok');
    const cliente = socketFalso();
    cliente.data.usuario = usuario;

    const ajeno = await gateway.unirse(cliente as never, { ticketId: 't-ajeno' });
    expect(ajeno.ok).toBe(false);
    expect(cliente.rooms.has('ticket:t-ajeno')).toBe(false);

    const propio = await gateway.unirse(cliente as never, { ticketId: 't-1' });
    expect(propio.ok).toBe(true);
    expect(cliente.rooms.has('ticket:t-1')).toBe(true);
  });

  it('mensaje sin estar en la sala se rechaza', async () => {
    const { gateway } = crearGateway('ok');
    const cliente = socketFalso();
    cliente.data.usuario = usuario;

    const r = await gateway.mensaje(cliente as never, {
      ticketId: 't-1',
      mensaje: 'hola',
    });
    expect(r.ok).toBe(false);
  });

  it('mensaje válido difunde previa al instante y luego confirma', async () => {
    const { gateway, servidor, responder } = crearGateway('ok');
    const cliente = conectado();

    const r = await gateway.mensaje(cliente as never, {
      ticketId: 't-1',
      mensaje: 'hola',
    });

    const emit = (servidor as unknown as { emit: jest.Mock }).emit.mock.calls;
    const previa = emit.find(([evento]) => evento === 'previa');
    expect(previa).toBeDefined();
    expect(previa?.[1].respuesta.pendiente).toBe(true);
    expect(responder).toHaveBeenCalledTimes(1);
    expect(r.ok).toBe(true);
  });

  it('dos mensajes en menos de 300 ms: el segundo se frena', async () => {
    const { gateway } = crearGateway('ok');
    const cliente = conectado();

    await gateway.mensaje(cliente as never, { ticketId: 't-1', mensaje: 'uno' });
    const segundo = await gateway.mensaje(cliente as never, {
      ticketId: 't-1',
      mensaje: 'dos',
    });
    expect(segundo.ok).toBe(false);
  });

  it('si la base falla, la previa se retira y nadie ve un fantasma', async () => {
    const { gateway, servidor } = crearGateway('fallo');
    const cliente = conectado();

    const r = await gateway.mensaje(cliente as never, {
      ticketId: 't-1',
      mensaje: 'hola',
    });

    const emit = (servidor as unknown as { emit: jest.Mock }).emit.mock.calls;
    expect(emit.find(([evento]) => evento === 'previa')).toBeDefined();
    expect(emit.find(([evento]) => evento === 'retirar')).toBeDefined();
    expect(r.ok).toBe(false);
  });

  it('señal de escritura sin estar en la sala no se difunde', async () => {
    const { gateway, servidor } = crearGateway('ok');
    const cliente = socketFalso();
    cliente.data.usuario = usuario;

    gateway.escribir(cliente as never, { ticketId: 't-1' });
    expect((servidor as unknown as { emit: jest.Mock }).emit).not.toHaveBeenCalled();
  });
});
