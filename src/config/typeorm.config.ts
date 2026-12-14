import { TypeOrmModuleOptions } from '@nestjs/typeorm';

export const typeOrmConfig = (): TypeOrmModuleOptions => {
  const host = process.env.DB_HOST ?? 'localhost';
  const port = Number(process.env.DB_PORT ?? 5432);
  const esLocal = host.includes('localhost') || host.includes('127.0.0.1');

  return {
    type: 'postgres',
    host,
    port,
    username: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME ?? 'postgres',
    ssl: esLocal ? false : { rejectUnauthorized: false },
    entities: [__dirname + '/../entities/*.entity{.ts,.js}'],
    synchronize: process.env.NODE_ENV !== 'production',
  };
};
