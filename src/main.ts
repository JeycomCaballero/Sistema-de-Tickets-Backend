import { NestFactory } from '@nestjs/core';
import { BadRequestException, Logger, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { json, urlencoded, type NextFunction, type Request, type Response } from 'express';
import helmet, { hidePoweredBy } from 'helmet';
import * as path from 'path';
import * as fs from 'fs';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ErrorCodes } from './common/constants/error-codes';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
  });
  const logger = new Logger('Bootstrap');

  app.use(hidePoweredBy());
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      strictTransportSecurity: { maxAge: 31536000, includeSubDomains: true },
    }),
  );

  app.use(json({ limit: '512kb' }));
  app.use(urlencoded({ extended: true, limit: '512kb' }));

  const dirUploads = path.join(process.cwd(), 'uploads');
  if (!fs.existsSync(dirUploads)) fs.mkdirSync(dirUploads, { recursive: true });
  app.useStaticAssets(dirUploads, { prefix: '/uploads/' });

  const origenes = (process.env.FRONTEND_URL ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (origenes.length === 0 && process.env.NODE_ENV === 'production') {
    logger.error(
      'FRONTEND_URL no definida: me niego a arrancar con CORS abierto en produccion.',
    );
    process.exit(1);
  }

  app.enableCors({
    origin: origenes.length > 0 ? origenes : true,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.headers.authorization || req.path.startsWith('/api/auth')) {
      res.setHeader('Cache-Control', 'no-store, private');
    }
    next();
  });

  app.setGlobalPrefix('api');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errores) => {
        const detalles = errores
          .map((e) => Object.values(e.constraints ?? {}))
          .flat()
          .join('. ');
        return new BadRequestException({
          code: ErrorCodes.DATOS_INVALIDOS,
          message: `Revisa los datos del formulario: ${detalles}`,
        });
      },
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());

  const puerto = process.env.PORT ?? 3001;
  await app.listen(puerto);
  logger.log(`API corriendo en http://localhost:${puerto}/api`);
}

bootstrap().catch((err) => {
  console.error('Error fatal arrancando la API', err);
  process.exit(1);
});
