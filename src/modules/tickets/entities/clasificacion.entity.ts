import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { Ticket } from './ticket.entity';

export type Categoria = 'acceso' | 'facturacion' | 'falla_tecnica' | 'otro';
export type Prioridad = 'alta' | 'normal';

export type Fuente = 'gemini' | 'local' | 'precheck' | 'error_ia';

@Entity('clasificaciones')
export class Clasificacion {
  @Column({ type: 'uuid', primary: true, default: () => 'gen_random_uuid()' })
  id: string;

  @Column({ type: 'uuid', name: 'ticket_id' })
  ticketId: string;

  @ManyToOne(() => Ticket, (ticket) => ticket.clasificaciones, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'ticket_id' })
  ticket?: Ticket;

  @Column({ type: 'text' })
  categoria: Categoria;

  @Column({ type: 'text' })
  prioridad: Prioridad;

  @Column({ default: false })
  revision: boolean;

  @Column({ type: 'text' })
  motivo: string;

  @Column({ type: 'text' })
  fuente: Fuente;

  @Column({ name: 'intercambio_ia', type: 'jsonb', nullable: true })
  intercambioIa?: Record<string, unknown>;

  @CreateDateColumn({ name: 'creado_en' })
  creadoEn: Date;
}
