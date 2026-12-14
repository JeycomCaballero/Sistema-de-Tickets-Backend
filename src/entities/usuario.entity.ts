import { Column, CreateDateColumn, Entity, OneToMany } from 'typeorm';
import { Ticket } from './ticket.entity';
import { Respuesta } from './respuesta.entity';
import { Sesion } from './sesion.entity';

export enum RolUsuario {
  ADMIN = 'admin',
  USER = 'user',
}

@Entity('usuarios')
export class Usuario {
  @Column({ type: 'uuid', primary: true, default: () => 'gen_random_uuid()' })
  id: string;

  @Column({ unique: true })
  email: string;

  @Column()
  nombre: string;

  @Column({ name: 'password_hash' })
  passwordHash: string;

  @Column({ default: RolUsuario.USER })
  rol: RolUsuario;

  @Column({ default: true })
  activo: boolean;

  @CreateDateColumn({ name: 'creado_en' })
  creadoEn: Date;

  @OneToMany(() => Ticket, (ticket) => ticket.usuario)
  tickets?: Ticket[];

  @OneToMany(() => Respuesta, (respuesta) => respuesta.autor)
  respuestas?: Respuesta[];

  @OneToMany(() => Sesion, (sesion) => sesion.usuario)
  sesiones?: Sesion[];
}
