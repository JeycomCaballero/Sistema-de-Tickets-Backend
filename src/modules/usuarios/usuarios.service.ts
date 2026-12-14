import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { RolUsuario, Usuario } from '../../entities/usuario.entity';
import { apiError } from '../../common/utils/api-error';
import { ErrorCodes } from '../../common/constants/error-codes';

@Injectable()
export class UsuariosService implements OnModuleInit {
  private readonly logger = new Logger(UsuariosService.name);

  constructor(
    @InjectRepository(Usuario)
    private readonly usuarios: Repository<Usuario>,
  ) {}

  async onModuleInit() {
    const hayAdmin = await this.usuarios.findOne({
      where: { rol: RolUsuario.ADMIN },
    });
    if (hayAdmin) return;

    const claveAdmin = process.env.SEED_ADMIN_PASSWORD ?? 'admin123';
    const clavePorDefecto = !process.env.SEED_ADMIN_PASSWORD || claveAdmin === 'admin123';

    await this.usuarios.save(
      this.usuarios.create({
        email: process.env.SEED_ADMIN_EMAIL ?? 'admin@demo.com',
        nombre: 'Administrador',
        passwordHash: await bcrypt.hash(claveAdmin, 11),
        rol: RolUsuario.ADMIN,
      }),
    );
    await this.usuarios.save(
      this.usuarios.create({
        email: 'cliente@demo.com',
        nombre: 'Cliente Demo',
        passwordHash: await bcrypt.hash('cliente123', 11),
        rol: RolUsuario.USER,
      }),
    );
    this.logger.warn('Semilla inicial creada: revisa el README para las credenciales');
    if (clavePorDefecto) {
      this.logger.warn(
        'El admin quedo con la clave de ejemplo. Define SEED_ADMIN_PASSWORD en el .env antes de exponer el servicio.',
      );
    }
  }

  async listar() {
    const usuarios = await this.usuarios.find({ order: { creadoEn: 'DESC' } });
    return usuarios.map((u) => ({
      id: u.id,
      email: u.email,
      nombre: u.nombre,
      rol: u.rol,
      activo: u.activo,
      creadoEn: u.creadoEn,
    }));
  }

  async alternarActivo(id: string) {
    const usuario = await this.usuarios.findOne({ where: { id } });
    if (!usuario) throw new NotFoundException('Usuario no encontrado');

    usuario.activo = !usuario.activo;
    const guardado = await this.usuarios.save(usuario);

    return {
      id: guardado.id,
      email: guardado.email,
      nombre: guardado.nombre,
      rol: guardado.rol,
      activo: guardado.activo,
      creadoEn: guardado.creadoEn,
    };
  }

  async cambiarRol(id: string, rol: RolUsuario, adminActualId: string) {
    if (rol !== RolUsuario.ADMIN && rol !== RolUsuario.USER) {
      throw apiError(400, ErrorCodes.ROL_INVALIDO, 'Rol no permitido');
    }

    if (id === adminActualId && rol !== RolUsuario.ADMIN) {
      throw apiError(
        400,
        ErrorCodes.AUTO_DEGRADACION,
        'No puedes quitarte tu propio rol de administrador',
      );
    }

    const usuario = await this.usuarios.findOne({ where: { id } });
    if (!usuario) throw new NotFoundException('Usuario no encontrado');

    usuario.rol = rol;
    const guardado = await this.usuarios.save(usuario);

    return {
      id: guardado.id,
      email: guardado.email,
      nombre: guardado.nombre,
      rol: guardado.rol,
      activo: guardado.activo,
      creadoEn: guardado.creadoEn,
    };
  }
}
