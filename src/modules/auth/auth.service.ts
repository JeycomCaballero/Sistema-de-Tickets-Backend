import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { JwtService } from '@nestjs/jwt';
import { Usuario, RolUsuario } from '../usuarios/entities/usuario.entity';
import { RegistroDto } from './dto/registro.dto';
import { LoginDto } from './dto/login.dto';

export interface RespuestaAuth {
  token: string;
  usuario: {
    id: string;
    email: string;
    nombre: string;
    rol: RolUsuario;
  };
}

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(Usuario)
    private readonly usuarios: Repository<Usuario>,
    private readonly jwt: JwtService,
  ) {}

  async registro(dto: RegistroDto): Promise<RespuestaAuth> {
    const existe = await this.usuarios.findOne({
      where: { email: dto.email.toLowerCase() },
    });
    if (existe) {
      throw new ConflictException('Ese email ya esta registrado');
    }

    const nuevo = this.usuarios.create({
      email: dto.email.toLowerCase(),
      nombre: dto.nombre.trim(),
      passwordHash: await bcrypt.hash(dto.password, 10),
      rol: RolUsuario.USER,
      activo: true,
    });

    try {
      const guardado = await this.usuarios.save(nuevo);
      return this.emitirToken(guardado);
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
      throw new UnauthorizedException('Credenciales invalidas');
    }

    if (!usuario.activo) {
      throw new ForbiddenException('Cuenta desactivada por un administrador');
    }

    return this.emitirToken(usuario);
  }

  private emitirToken(usuario: Usuario): RespuestaAuth {
    const payload = {
      sub: usuario.id,
      email: usuario.email,
      nombre: usuario.nombre,
      rol: usuario.rol,
    };

    return {
      token: this.jwt.sign(payload),
      usuario: {
        id: usuario.id,
        email: usuario.email,
        nombre: usuario.nombre,
        rol: usuario.rol,
      },
    };
  }
}
