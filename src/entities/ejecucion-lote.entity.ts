import { Column, CreateDateColumn, Entity } from 'typeorm';

export interface ResultadoTicketLote {
  id: string;
  categoria: string;
  prioridad: string;
  revision: boolean;
  motivo: string;
  fuente: string;
  ms: number;
  invalidado?: boolean;
  motivoInvalidacion?: string;
  idOriginal?: string;
  idReasignado?: string;
  ticketId?: string;
}

@Entity('ejecuciones_lote')
export class EjecucionLote {
  @Column({ type: 'uuid', primary: true, default: () => 'gen_random_uuid()' })
  id: string;

  @Column({ type: 'int' })
  total: number;

  @Column({ type: 'int', name: 'total_alta' })
  totalAlta: number;

  @Column({ type: 'int', name: 'total_revision' })
  totalRevision: number;

  @Column({ type: 'int', name: 'total_invalidados', default: 0 })
  totalInvalidados: number;

  @Column({ type: 'int', name: 'total_reasignados', default: 0 })
  totalReasignados: number;

  @Column({ type: 'jsonb' })
  resultados: ResultadoTicketLote[];

  @Column({ type: 'int', name: 'duracion_ms' })
  duracionMs: number;

  @Column({ type: 'text', name: 'nombre_archivo', nullable: true })
  nombreArchivo?: string | null;

  @CreateDateColumn({ name: 'creado_en' })
  creadoEn: Date;
}
