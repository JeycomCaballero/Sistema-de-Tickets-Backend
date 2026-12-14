import { createHash, randomBytes } from 'crypto';
import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { JwtService } from '@nestjs/jwt';
import { Usuario, RolUsuario } from '../../entities/usuario.entity';
import { Sesion } from '../../entities/sesion.entity';
import { RegistroDto } from './dto/registro.dto';
import { LoginDto } from './dto/login.dto';
import { apiError } from '../../common/utils/api-error';
import { ErrorCodes } from '../../common/constants/error-codes';

const RONDAS_BCRYPT = 11;

export interface UsuarioPublico {
  id: string;
  email: string;
  nombre: string;
  rol: RolUsuario;
}

export interface RespuestaAuth {
  accessToken: string;
  refreshToken: string;
  usuario: UsuarioPublico;
}

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(Usuario)
    private readonly usuarios: Repository<Usuario>,
    @InjectRepository(Sesion)
    private readonly sesiones: Repository<Sesion>,
    private readonly jwt: JwtService,
  ) {}

  async registro(dto: RegistroDto): Promise<RespuestaAuth> {
    const existe = await this.usuarios.findOne({
      where: { email: dto.email.toLowerCase() },
    });
    if (existe) {
      throw new ConflictException({
        code: ErrorCodes.CORREO_REGISTRADO,
        message: 'Ese email ya está registrado',
      });
    }

    const nuevo = this.usuarios.create({
      email: dto.email.toLowerCase(),
      nombre: dto.nombre.trim(),
      passwordHash: await bcrypt.hash(dto.password, RONDAS_BCRYPT),
      rol: RolUsuario.USER,
      activo: true,
    });

    try {
      const guardado = await this.usuarios.save(nuevo);
      return this.emitirTokens(guardado);
    } catch {
      throw new BadRequestException('No se pudo crear la cuenta');
    }
  }

  async login(dto: LoginDto): Promise<RespuestaAuth> {
    const usuario = await this.usuarios.findOne({
      where: { email: dto.email.toLowerCase() },
    });

    if (
      !usuario ||
      !(await bcrypt.compare(dto.password, usuario.passwordHash))
    ) {
      throw new UnauthorizedException({
        code: ErrorCodes.CREDENCIALES_INVALIDAS,
        message: 'Correo o contraseña incorrectos',
      });
    }

    if (!usuario.activo) {
      throw new ForbiddenException({
        code: ErrorCodes.CUENTA_DESACTIVADA,
        message: 'Cuenta desactivada por un administrador',
      });
    }

    return this.emitirTokens(usuario);
  }

  async perfil(usuarioId: string): Promise<UsuarioPublico> {
    const usuario = await this.usuarios.findOne({ where: { id: usuarioId } });
    if (!usuario || !usuario.activo) {
      throw new UnauthorizedException('La sesión ya no es válida');
    }
    return {
      id: usuario.id,
      email: usuario.email,
      nombre: usuario.nombre,
      rol: usuario.rol,
    };
  }

  async refresh(refreshToken: string): Promise<RespuestaAuth> {
    const hash = this.hashSha256(refreshToken);
    const sesion = await this.sesiones.findOne({
      where: { refreshHash: hash, revocada: false },
      relations: { usuario: true },
    });

    if (!sesion || sesion.expiraEn.getTime() <= Date.now()) {
      throw apiError(401, ErrorCodes.SESION_INVALIDA, 'Tu sesión expiró. Inicia sesión de nuevo.');
    }

    if (!sesion.usuario || !sesion.usuario.activo) {
      throw apiError(401, ErrorCodes.CUENTA_DESACTIVADA, 'La cuenta está desactivada');
    }

    sesion.revocada = true;
    await this.sesiones.save(sesion);

    return this.emitirTokens(sesion.usuario);
  }

  async logout(refreshToken: string): Promise<{ ok: boolean }> {
    const hash = this.hashSha256(refreshToken);
    await this.sesiones.update(
      { refreshHash: hash, revocada: false },
      { revocada: true },
    );
    return { ok: true };
  }

  async revocarSesionesDeUsuario(usuarioId: string): Promise<void> {
    await this.sesiones.update(
      { usuarioId, revocada: false },
      { revocada: true },
    );
  }

  private async emitirTokens(usuario: Usuario): Promise<RespuestaAuth> {
    const refreshToken = randomBytes(48).toString('base64url');
    const expiraEn = new Date(
      Date.now() + this.diasRefresh() * 24 * 60 * 60 * 1000,
    );

    const sesion = await this.sesiones.save(
      this.sesiones.create({
        usuarioId: usuario.id,
        refreshHash: this.hashSha256(refreshToken),
        expiraEn,
      }),
    );

    const accessToken = await this.jwt.signAsync({
      sub: usuario.id,
      sid: sesion.id,
      email: usuario.email,
      nombre: usuario.nombre,
      rol: usuario.rol,
    });

    return {
      accessToken,
      refreshToken,
      usuario: {
        id: usuario.id,
        email: usuario.email,
        nombre: usuario.nombre,
        rol: usuario.rol,
      },
    };
  }

  private hashSha256(refreshToken: string): string {
    return createHash('sha256').update(refreshToken).digest('hex');
  }

  private diasRefresh(): number {
    const dias = Number(process.env.JWT_TTL_REFRESH_DIAS);
    return Number.isFinite(dias) && dias > 0 ? dias : 7;
  }
}
