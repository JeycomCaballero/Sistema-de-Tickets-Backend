import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { resolve } from 'path';
import { config } from 'dotenv';

config({ path: resolve(__dirname, '../../.env') });

export const typeOrmConfig = (): TypeOrmModuleOptions => {
  const host = process.env.DB_HOST ?? 'localhost';
  const port = Number(process.env.DB_PORT ?? 5432);

  return {
    type: 'postgres',
    host,
    port,
    username: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME ?? 'postgres',
    ssl: { rejectUnauthorized: false },
    entities: [
      __dirname + '/../modules/**/*.entity{.ts,.js}',
    ],
    synchronize: process.env.NODE_ENV !== 'production',
  };
};
