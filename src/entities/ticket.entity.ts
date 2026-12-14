import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, OneToMany } from 'typeorm';
import { Usuario } from './usuario.entity';
import { Clasificacion } from './clasificacion.entity';
import { Respuesta } from './respuesta.entity';

export type EstadoTicket = 'abierto' | 'en_proceso' | 'resuelto';
export type OrigenTicket = 'usuario' | 'lote';

@Entity('tickets')
export class Ticket {
  @Column({ type: 'uuid', primary: true, default: () => 'gen_random_uuid()' })
  id: string;

  @Column({ type: 'text', nullable: true })
  titulo?: string;

  @Column({ type: 'text' })
  texto: string;

  @Column({ type: 'uuid', name: 'usuario_id', nullable: true })
  usuarioId?: string;

  @ManyToOne(() => Usuario, (usuario) => usuario.tickets, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'usuario_id' })
  usuario?: Usuario;

  @Column({ type: 'text', default: 'abierto' })
  estado: EstadoTicket;

  @Column({ name: 'atendido_manual', default: false })
  atendidoManual: boolean;

  @Column({
    type: 'text',
    name: 'id_externo',
    nullable: true,
    comment: 'ID original del archivo en cargas masivas (lote). NULL en tickets de usuario.',
  })
  idExterno?: string | null;

  @Column({
    type: 'text',
    default: 'usuario',
    comment: 'Como entro el ticket: usuario (portal) o lote (carga masiva).',
  })
  origen: OrigenTicket;

  @CreateDateColumn({ name: 'creado_en' })
  creadoEn: Date;

  @OneToMany(() => Clasificacion, (clasificacion) => clasificacion.ticket)
  clasificaciones?: Clasificacion[];

  @OneToMany(() => Respuesta, (respuesta) => respuesta.ticket)
  respuestas?: Respuesta[];
}
