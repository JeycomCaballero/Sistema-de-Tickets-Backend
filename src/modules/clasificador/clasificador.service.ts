import { Injectable, Logger } from '@nestjs/common';
import {
  Categoria,
  Fuente,
  Prioridad,
} from '../tickets/entities/clasificacion.entity';

const CATEGORIAS: Categoria[] = ['acceso', 'facturacion', 'falla_tecnica', 'otro'];
const PRIORIDADES: Prioridad[] = ['alta', 'normal'];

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

@Injectable()
export class ClasificadorService {
  private readonly logger = new Logger(ClasificadorService.name);

  async clasificar(texto: string): Promise<ClasificacionResultado> {
    const registro: Record<string, unknown> = {
      ts: new Date().toISOString(),
    };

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

    const modelo = process.env.GEMINI_MODEL ?? 'gemini-2.0-flash';
    const prompt = INSTRUCCIONES + '\n\nTicket:\n"""\n' + texto + '\n"""';
    registro.modelo = modelo;
    registro.prompt = prompt;

    try {
      const respuesta = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/' +
          modelo +
          ':generateContent?key=' +
          encodeURIComponent(apiKey),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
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
          signal: AbortSignal.timeout(15000),
        },
      );

      const crudo = await respuesta.text();
      registro.respuestaCruda = crudo.slice(0, 4000);

      if (!respuesta.ok) {
        registro.error = 'HTTP ' + respuesta.status;
        return this.falloIA(registro);
      }

      const json = JSON.parse(crudo) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const textoRespuesta = json.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!textoRespuesta) {
        registro.error = 'Gemini no devolvio texto en candidates[0]';
        return this.falloIA(registro);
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
        return this.falloIA(registro);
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
      registro.error = 'Error llamando a Gemini: ' + (error as Error).message;
      return this.falloIA(registro);
    }
  }

  private falloIA(registro: Record<string, unknown>): ClasificacionResultado {
    this.logger.warn('Clasificador IA fallo: ' + String(registro['error']));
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

  private reglasLocales(
    texto: string,
  ): Omit<ClasificacionResultado, 'intercambioIa'> {
    const t = texto.toLowerCase();

    const esAcceso = /(contrase|password|iniciar sesi|login|entrar a la cuenta|bloquead|2fa|verificaci)/.test(t);
    const esFacturacion = /(factur|pago|cobr|suscripci|reembols|tarjeta|cargo)/.test(t);
    const esFalla = /(error|falla|fallo|no funciona|lent|crashea|cuelga|congel|caid|se cierra|se cierre|no arranca)/.test(t);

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
