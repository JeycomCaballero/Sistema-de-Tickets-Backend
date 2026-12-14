import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { Usuario } from '../../entities/usuario.entity';
import { Sesion } from '../../entities/sesion.entity';

const TTL_CACHE_MS = 30_000;

interface EntradaCache {
  expira: number;
  payload: { sub: string; sid: string; email: string; nombre: string; rol: string };
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly cache = new Map<string, EntradaCache>();

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    @InjectRepository(Usuario)
    private readonly usuarios: Repository<Usuario>,
    @InjectRepository(Sesion)
    private readonly sesiones: Repository<Sesion>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const header: string = request.headers['authorization'] ?? '';
    const queryToken: string | undefined = request.query?.token;
    const token =
      (header.startsWith('Bearer ') ? header.slice(7) : null) ?? queryToken ?? null;

    if (!token) {
      throw new UnauthorizedException('Falta el token de acceso');
    }

    let payload: EntradaCache['payload'];
    try {
      payload = await this.jwt.verifyAsync(token, {
        secret: this.config.get<string>('JWT_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Token invalido o expirado');
    }

    if (!payload?.sub || !payload?.sid) {
      throw new UnauthorizedException('Token invalido o expirado');
    }

    const clave = payload.sub + ':' + payload.sid;
    const enCache = this.cache.get(clave);
    const ahora = Date.now();

    if (enCache && enCache.expira > ahora) {
      request.user = { ...enCache.payload };
      return true;
    }

    const vigente = await this.sesiones
      .createQueryBuilder('sesion')
      .innerJoin(Usuario, 'usuario', 'usuario.id = sesion.usuario_id')
      .where('sesion.id = :sid', { sid: payload.sid })
      .andWhere('sesion.revocada = false')
      .andWhere('sesion.expira_en > now()')
      .andWhere('usuario.id = :sub', { sub: payload.sub })
      .andWhere('usuario.activo = true')
      .getExists();

    if (!vigente) {
      this.cache.delete(clave);
      throw new UnauthorizedException('La sesión ya no es válida');
    }

    this.cache.set(clave, { expira: ahora + TTL_CACHE_MS, payload });
    request.user = { ...payload };
    return true;
  }
}
