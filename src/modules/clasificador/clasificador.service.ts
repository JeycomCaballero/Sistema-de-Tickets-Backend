/**
 * Motor de clasificación automática de solicitudes — el "helper" del sistema.
 *
 * Cadena de decisión, de la más barata a la más cara:
 *   1. precheck: el texto vacío se resuelve sin gastar una llamada al modelo.
 *   2. motor local por reglas: corre sin credenciales y sirve de respaldo.
 *   3. modelo Gemini en vivo: salida forzada a JSON y validada campo por campo.
 *
 * Ante un fallo del modelo hay dos salidas, y la elige quien llama:
 *   - lote del reto: contrato estricto del PDF (otro / normal / revisión true).
 *   - flujos de producción (crear ticket, analizar): rescate con el motor local
 *     para que una cuota agotada no mande todo a revisión manual.
 */
import { Injectable, Logger } from '@nestjs/common';
import type {
  Categoria,
  Fuente,
  Prioridad,
} from '../../entities/clasificacion.entity';

const CATEGORIAS: Categoria[] = ['acceso', 'facturacion', 'falla_tecnica', 'otro'];
const PRIORIDADES: Prioridad[] = ['alta', 'normal'];

const MODELOS_2026 = [
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash-lite',
];

const TIMEOUT_MS = 30_000;
const PAUSA_MS = 120_000;

const INSTRUCCIONES = `Eres el clasificador automatico de tickets de soporte de una empresa.
Clasifica el ticket del usuario y responde SOLO con un objeto JSON valido, sin texto adicional.

Reglas:
1. categoria: una de "acceso", "facturacion", "falla_tecnica" u "otro".
   - acceso: no poder entrar a la cuenta, contrasenas, bloqueos, verificacion en dos pasos.
   - facturacion: pagos, facturas, cobros, suscripciones, reembolsos.
   - falla_tecnica: errores, caidas del sistema, funciones que no funcionan, el sistema se cierra.
   - otro: cualquier otra cosa (consultas, solicitudes, dudas generales). Si el mensaje es
     claro y no encaja en las primeras tres, usa otro.
2. prioridad: "alta" SOLO si la operacion del usuario esta completamente detenida y no tiene
   ninguna alternativa para seguir trabajando. Si tiene una alternativa o es una molestia
   parcial, es "normal".
3. revision: true si el ticket es ambiguo, puede caer en varias categorias o falta informacion
   clave para decidir. Si el mensaje es claro, usa false.
4. motivo: una frase corta en espanol que justifique la decision.`;

export interface ClasificacionResultado {
  categoria: Categoria;
  prioridad: Prioridad;
  revision: boolean;
  motivo: string;
  fuente: Fuente;
  intercambioIa: Record<string, unknown>;
}

export interface OpcionesClasificar {
  rescateLocal?: boolean;
}

@Injectable()
export class ClasificadorService {
  private readonly logger = new Logger(ClasificadorService.name);
  private readonly modelos: string[];
  private indiceModelo = 0;
  private readonly pausas = new Map<string, number>();

  constructor() {
    const deEnv = (process.env.GEMINI_MODELOS ?? process.env.GEMINI_MODEL ?? '')
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean);
    this.modelos = [...new Set([...deEnv, ...MODELOS_2026])];
  }

  async clasificar(
    texto: string,
    opciones?: OpcionesClasificar,
  ): Promise<ClasificacionResultado> {
    const registro: Record<string, unknown> = {
      ts: new Date().toISOString(),
    };

    // Regla del reto: el vacío se resuelve ANTES del modelo y siempre queda
    // en revisión humana. Ahorra la llamada y evita pagar por texto sin contenido.
    if (!texto || !texto.trim()) {
      return {
        categoria: 'otro',
        prioridad: 'normal',
        revision: true,
        motivo:
          'Ticket vacio o con solo espacios: se resuelve antes de llamar al clasificador, segun la regla del reto.',
        fuente: 'precheck',
        intercambioIa: registro,
      };
    }

    // Sin llave no hay modelo en vivo: clasifica el motor local con las mismas
    // validaciones, para que el sistema siga operando sin credenciales.
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || !apiKey.trim()) {
      const resultado = this.reglasLocales(texto);
      registro.modo = 'simulacion-local';
      registro.texto = texto;
      registro.resultadoSimulado = {
        categoria: resultado.categoria,
        prioridad: resultado.prioridad,
        revision: resultado.revision,
        motivo: resultado.motivo,
      };
      return { ...resultado, intercambioIa: registro };
    }

    const prompt = INSTRUCCIONES + '\n\nTicket:\n"""\n' + texto + '\n"""';
    registro.prompt = prompt;
    const rotaciones: { de: string; causa: string }[] = [];
    registro.rotaciones = rotaciones;

    const intentosMax = this.modelos.length;
    let modelo = this.elegirModelo();

    for (let intento = 0; intento < intentosMax; intento++) {
      if (!modelo) break;
      const actual: string = modelo;
      registro.modelo = actual;
      try {
        const respuesta = await fetch(
          'https://generativelanguage.googleapis.com/v1beta/models/' +
            actual +
            ':generateContent',
          {
            method: 'POST',
            headers: {
              'x-goog-api-key': apiKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              // temperature 0 + esquema cerrado: la salida del modelo no se deja
              // a la buena fe; aun así se valida campo por campo al recibir.
              generationConfig: {
                temperature: 0,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: 'OBJECT',
                  properties: {
                    categoria: { type: 'STRING', enum: CATEGORIAS },
                    prioridad: { type: 'STRING', enum: PRIORIDADES },
                    revision: { type: 'BOOLEAN' },
                    motivo: { type: 'STRING' },
                  },
                  required: ['categoria', 'prioridad', 'revision', 'motivo'],
                  propertyOrdering: ['categoria', 'prioridad', 'revision', 'motivo'],
                },
              },
            }),
            signal: AbortSignal.timeout(TIMEOUT_MS),
          },
        );

        const crudo = await respuesta.text();
        registro.respuestaCruda = crudo.slice(0, 4000);

        if (!respuesta.ok) {
          if (respuesta.status === 429 || respuesta.status === 503) {
            this.pausar(actual);
            const causa =
              respuesta.status === 429 ? 'cuota agotada' : 'modelo saturado';
            rotaciones.push({ de: actual, causa });
            this.logger.warn(
              (respuesta.status === 429
                ? 'Cuota agotada'
                : 'Alta demanda en Google') +
                ' en ' +
                actual +
                ': paso al siguiente modelo disponible',
            );
            modelo = this.elegirModelo();
            continue;
          }
          if (respuesta.status === 404) {
            this.retirar(actual);
            rotaciones.push({ de: actual, causa: 'modelo retirado' });
            this.logger.warn(
              actual + ' ya no esta disponible: lo quito de la cadena',
            );
            modelo = this.elegirModelo();
            continue;
          }
          registro.error = 'HTTP ' + respuesta.status + ': ' + crudo.slice(0, 300);
          return this.falloIA(registro, texto, opciones);
        }

        const json = JSON.parse(crudo) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        const textoRespuesta = json.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!textoRespuesta) {
          registro.error = 'Gemini no devolvio texto en candidates[0]';
          return this.falloIA(registro, texto, opciones);
        }

        const limpio = textoRespuesta
          .replace(/^```(json)?/i, '')
          .replace(/```$/, '')
          .trim();

        let datos: Record<string, unknown>;
        try {
          datos = JSON.parse(limpio) as Record<string, unknown>;
        } catch {
          const inicio = limpio.indexOf('{');
          const fin = limpio.lastIndexOf('}');
          if (inicio === -1 || fin <= inicio) throw new Error('sin objeto JSON');
          datos = JSON.parse(limpio.slice(inicio, fin + 1)) as Record<string, unknown>;
        }

        // Validación campo por campo: dominio cerrado, booleano real y motivo con
        // contenido. Cualquier incumplimiento cuenta como fallo y activa la
        // ruta de contrato/rescate, nunca rompe el lote.
        const categoria = CATEGORIAS.includes(datos.categoria as Categoria)
          ? (datos.categoria as Categoria)
          : null;
        const prioridad = PRIORIDADES.includes(datos.prioridad as Prioridad)
          ? (datos.prioridad as Prioridad)
          : null;
        const motivo =
          typeof datos.motivo === 'string' && datos.motivo.trim()
            ? datos.motivo.trim()
            : null;
        const revision = typeof datos.revision === 'boolean' ? datos.revision : null;

        if (!categoria || !prioridad || motivo === null || revision === null) {
          registro.error =
            'Salida invalida del clasificador (campos faltantes o fuera de dominio)';
          registro.salidaParseada = datos;
          return this.falloIA(registro, texto, opciones);
        }

        return {
          categoria,
          prioridad,
          revision,
          motivo,
          fuente: 'gemini',
          intercambioIa: registro,
        };
      } catch (error) {
        const nombre = (error as Error).name;
        if (nombre === 'TimeoutError' || nombre === 'AbortError') {
          this.pausar(actual);
          rotaciones.push({ de: actual, causa: 'demora excesiva' });
          this.logger.warn(
            actual + ' tardo demasiado: paso al siguiente modelo disponible',
          );
          modelo = this.elegirModelo();
          continue;
        }
        registro.error = 'Error llamando a Gemini: ' + (error as Error).message;
        return this.falloIA(registro, texto, opciones);
      }
    }

    registro.error =
      'Todos los modelos estan en pausa por cuota o demora. Intenta de nuevo mas tarde.';
    return this.falloIA(registro, texto, opciones);
  }

  private elegirModelo(): string | null {
    const ahora = Date.now();
    for (let i = 0; i < this.modelos.length; i++) {
      const idx = (this.indiceModelo + i) % this.modelos.length;
      const modelo = this.modelos[idx];
      if ((this.pausas.get(modelo) ?? 0) > ahora) continue;
      this.indiceModelo = idx;
      return modelo;
    }
    return null;
  }

  private pausar(modelo: string) {
    this.pausas.set(modelo, Date.now() + PAUSA_MS);
  }

  private retirar(modelo: string) {
    const pos = this.modelos.indexOf(modelo);
    if (pos >= 0) this.modelos.splice(pos, 1);
    this.pausas.delete(modelo);
    this.indiceModelo = 0;
  }

  /**
   * Fallo del modelo en vivo. El lote del reto exige la salida estricta del
   * PDF (otro / normal / revisión true, fuente error_ia); los flujos de
   * producción piden rescate: el motor local clasifica para que una cuota
   * agotada no mande todo a revisión manual.
   */
  private falloIA(
    registro: Record<string, unknown>,
    texto: string,
    opciones?: OpcionesClasificar,
  ): ClasificacionResultado {
    this.logger.warn('Clasificador IA fallo: ' + String(registro['error']));
    if (opciones?.rescateLocal) return this.rescatarPorReglas(texto, registro);
    return {
      categoria: 'otro',
      prioridad: 'normal',
      revision: true,
      motivo:
        'Fallo o salida invalida del clasificador: se marca para revision humana, segun la regla del reto.',
      fuente: 'error_ia',
      intercambioIa: registro,
    };
  }

  /**
   * Rescate de producción: el motor local decide con el texto real. La
   * revisión queda como la dicte ese motor (claro -> false, ambiguo -> true),
   * no se fuerza a true, y el motivo explica que el modelo vivo no respondió.
   */
  private rescatarPorReglas(
    texto: string,
    registro: Record<string, unknown>,
  ): ClasificacionResultado {
    const resultado = this.reglasLocales(texto);
    return {
      ...resultado,
      motivo: 'Modelo en vivo no disponible: ' + resultado.motivo,
      intercambioIa: { ...registro, rescatadoPor: 'motor-local' },
    };
  }

  /**
   * Motor local: las reglas del reto escritas como expresiones. Corre sin
   * credenciales y sin latencia, con las mismas cuatro categorías y la misma
   * puerta de prioridad alta ("operación detenida sin alternativa").
   */
  private reglasLocales(
    texto: string,
  ): Omit<ClasificacionResultado, 'intercambioIa'> {
    const t = texto.toLowerCase();

    const esAcceso = /(contrase|password|iniciar sesi|login|entrar a la cuenta|bloquead|2fa|verificaci)/.test(t);
    const esFacturacion = /(factur|pago|cobr|suscripci|reembols|tarjeta|cargo)/.test(t);
    const esFalla = /(error|falla|fallo|no funciona|lent|crashea|cuelga|congel|caid|se cierra|se cierre|no arranca)/.test(
t);

    // Ambigüedad: texto vago o que enciende varias categorías a la vez. Mejor
    // revisión humana que adivinar — es la regla 3 del reto.
    const vago = /(aviso|algo raro|no s[eé] qu[eé]|no me deja avanzar|no se qu[eé] hacer|pasa algo)/.test(t);
    const senales = Number(esAcceso) + Number(esFacturacion) + Number(esFalla);
    const esAmbiguo = vago || senales >= 2;

    const operacionDetenida =
      /(detenid|parad|no puedo (trabajar|operar|vender|facturar)|producci[oó]n parada|totalmente caid)/.test(t);

    if (esAmbiguo) {
      return {
        categoria: 'otro',
        prioridad: 'normal',
        revision: true,
        motivo:
          'Mensaje ambiguo o mezcla varios temas: falta informacion para clasificarlo con certeza.',
        fuente: 'local',
      };
    }

    let categoria: Categoria = 'otro';
    let motivo =
      'Solicitud clara que no corresponde a acceso, facturacion ni falla tecnica: se clasifica como otro.';

    if (esAcceso) {
      categoria = 'acceso';
      motivo =
        'El ticket describe un problema para acceder a la cuenta (credenciales o bloqueo).';
    } else if (esFacturacion) {
      categoria = 'facturacion';
      motivo = 'El ticket trata de pagos, facturas, cobros o suscripciones.';
    } else if (esFalla) {
      categoria = 'falla_tecnica';
      motivo =
        'El ticket reporta un error o una funcion que no funciona (el sistema falla o se cierra).';
    }

    if (operacionDetenida) {
      return {
        categoria,
        prioridad: 'alta',
        revision: false,
        motivo: motivo + ' La operacion esta detenida sin alternativa: prioridad alta.',
        fuente: 'local',
      };
    }

    return {
      categoria,
      prioridad: 'normal',
      revision: false,
      motivo,
      fuente: 'local',
    };
  }
}
