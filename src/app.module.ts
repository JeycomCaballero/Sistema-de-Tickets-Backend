import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { typeOrmConfig } from './config/typeorm.config';
import { CommonModule } from './common/common.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsuariosModule } from './modules/usuarios/usuarios.module';
import { TicketsModule } from './modules/tickets/tickets.module';
import { NotificacionesModule } from './modules/notificaciones/notificaciones.module';
import { ChatModule } from './modules/chat/chat.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot({
      throttlers: [
        { name: 'default', ttl: 60_000, limit: 300 },
        { name: 'auth', ttl: 60_000, limit: 10 },
        { name: 'clasificador', ttl: 60_000, limit: 20 },
        { name: 'chat', ttl: 60_000, limit: 60 },
      ],
    }),
    TypeOrmModule.forRootAsync({ useFactory: typeOrmConfig }),
    CommonModule,
    AuthModule,
    UsuariosModule,
    TicketsModule,
    NotificacionesModule,
    ChatModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
