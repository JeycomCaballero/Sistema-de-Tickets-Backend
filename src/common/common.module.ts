import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import type { SignOptions } from 'jsonwebtoken';
import { EntitiesModule } from '../entities/entities.module';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';

@Global()
@Module({
  imports: [
    EntitiesModule,
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_SECRET'),
        signOptions: {
          expiresIn: (config.get<string>('JWT_TTL_ACCESS') ??
            '15m') as SignOptions['expiresIn'],
        },
      }),
    }),
  ],
  providers: [JwtAuthGuard, RolesGuard],
  exports: [EntitiesModule, JwtModule, JwtAuthGuard, RolesGuard],
})
export class CommonModule {}
