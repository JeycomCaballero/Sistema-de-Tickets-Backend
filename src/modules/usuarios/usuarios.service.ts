import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { Usuario, RolUsuario } from './entities/usuario.entity';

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

    await this.usuarios.save(
      this.usuarios.create({
        email: 'admin@demo.com',
        nombre: 'Admin Demo',
        passwordHash: await bcrypt.hash('admin123', 10),
        rol: RolUsuario.ADMIN,
      }),
    );
    await this.usuarios.save(
      this.usuarios.create({
        email: 'user@demo.com',
        nombre: 'Usuario Demo',
        passwordHash: await bcrypt.hash('user1234', 10),
        rol: RolUsuario.USER,
      }),
    );
    this.logger.warn(
      'Semilla creada: admin@demo.com / admin123 y user@demo.com / user1234 (cambialas antes de exponer)',
    );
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
}
