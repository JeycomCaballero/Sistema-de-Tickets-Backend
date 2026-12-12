import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const logger = new Logger('Bootstrap');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );

  const origin = (process.env.FRONTEND_URL ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (origin.length === 0 && process.env.NODE_ENV === 'production') {
    logger.error('No se ha definido el FRONTEND_URL');
    process.exit(1);
  }

  app.enableCors({
    origin: origin.length > 0 ? origin : true,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  app.setGlobalPrefix('api');

  const puerto = process.env.PORT ?? 3001;
  await app.listen(puerto);
  logger.log('Servidor corriendo en el puerto ' + puerto);
}

bootstrap().catch((err) => {
  console.error('Error fatal arrancando la API', err);
  process.exit(1);
});
