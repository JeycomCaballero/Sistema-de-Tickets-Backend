import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { Ticket } from './ticket.entity';
import { Usuario } from './usuario.entity';

export interface ImagenAdjunta {
  url: string;
  nombre: string;
  tipo: string;
  tamano: number;
}

@Entity('respuestas')
export class Respuesta {
  @Column({ type: 'uuid', primary: true, default: () => 'gen_random_uuid()' })
  id: string;

  @Column({ type: 'uuid', name: 'ticket_id' })
  ticketId: string;

  @ManyToOne(() => Ticket, (ticket) => ticket.respuestas, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'ticket_id' })
  ticket?: Ticket;

  @Column({ type: 'uuid', name: 'autor_id', nullable: true })
  autorId?: string;

  @ManyToOne(() => Usuario, (usuario) => usuario.respuestas, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'autor_id' })
  autor?: Usuario;

  @Column({ name: 'autor_nombre' })
  autorNombre: string;

  @Column({ name: 'es_staff', default: false })
  esStaff: boolean;

  @Column({ type: 'text' })
  mensaje: string;

  @Column({
    type: 'jsonb',
    name: 'imagenes',
    nullable: true,
    comment: 'Imagenes adjuntas del mensaje de chat (preview + click para ampliar).',
  })
  imagenes?: ImagenAdjunta[] | null;

  @CreateDateColumn({ name: 'creado_en' })
  creadoEn: Date;
}
