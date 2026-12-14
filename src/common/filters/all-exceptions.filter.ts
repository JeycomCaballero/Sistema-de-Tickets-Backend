import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { ApiException } from '../utils/api-error';
import { ErrorCodes } from '../constants/error-codes';

interface CuerpoErrorNormalizado {
  statusCode: number;
  code: string;
  message: string;
  detalles?: Record<string, unknown>;
}

const MENSAJE_5XX = 'Algo salio inesperado. Intenta de nuevo en unos momentos.';

const TRADUCCIONES_4XX: Array<{ patron: RegExp; code: string; mensaje: string }> = [
  {
    patron: /throttler|too many requests/i,
    code: 'DEMASIADAS_SOLICITUDES',
    mensaje:
      'Estas haciendo muchas acciones seguidas. Espera un momento e intentalo otra vez.',
  },
  {
    patron: /unexpected token|invalid json|expected property|entity too large|payload too large|characters are not allowed/i,
    code: 'DATOS_INVALIDOS',
    mensaje:
      'Los datos enviados no tienen el formato esperado. Refresca la pagina e intentalo de nuevo.',
  },
  {
    patron: /cannot (get|post|put|patch|delete)/i,
    code: 'HTTP_404',
    mensaje: 'No encontramos la seccion que buscabas.',
  },
];

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const normalizado = this.normalizar(exception);
    const ruta =
      String(request?.method ?? '') + ' ' + String(request?.originalUrl ?? request?.url ?? '');
    const detalles = normalizado.detalles
      ? ' | ' + JSON.stringify(normalizado.detalles)
      : '';

    if (normalizado.statusCode >= 500) {
      this.logger.error(
        ruta + ' -> ' + normalizado.code + ' [' + normalizado.statusCode + ']',
        exception instanceof Error ? exception.stack : String(exception),
      );
    } else {
      this.logger.warn(
        ruta +
          ' -> ' +
          normalizado.code +
          ' [' +
          normalizado.statusCode +
          ']: ' +
          normalizado.message +
          detalles,
      );
    }

    response.status(normalizado.statusCode).json(normalizado);
  }

  private normalizar(exception: unknown): CuerpoErrorNormalizado {
    if (exception instanceof ApiException) {
      const body = exception.getResponse() as {
        code: string;
        message: string;
        detalles?: Record<string, unknown>;
      };
      const normalizado: CuerpoErrorNormalizado = {
        statusCode: exception.getStatus(),
        code: body.code,
        message: body.message,
      };
      if (body.detalles) {
        normalizado.detalles = body.detalles;
      }
      return normalizado;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();

      let message: string;
      if (typeof body === 'string') {
        message = body;
      } else if (body && typeof body === 'object' && 'message' in body) {
        const raw = (body as { message: unknown }).message;
        message = Array.isArray(raw) ? raw.join('. ') : String(raw);
      } else {
        message = exception.message;
      }

      if (status >= 500) {
        return {
          statusCode: status,
          code: ErrorCodes.ERROR_INESPERADO,
          message: MENSAJE_5XX,
        };
      }

      for (const t of TRADUCCIONES_4XX) {
        if (t.patron.test(message)) {
          return { statusCode: status, code: t.code, message: t.mensaje };
        }
      }

      return {
        statusCode: status,
        code: `HTTP_${status}`,
        message,
      };
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: ErrorCodes.ERROR_INESPERADO,
      message: MENSAJE_5XX,
    };
  }
}
