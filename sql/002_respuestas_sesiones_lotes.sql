create table if not exists public.respuestas (
  id          uuid primary key default gen_random_uuid(),
  ticket_id   uuid not null references public.tickets(id) on delete cascade,
  autor_id    uuid references public.usuarios(id) on delete set null,
  autor_nombre text not null,
  es_staff    boolean not null default false,
  mensaje     text not null,
  creado_en   timestamptz not null default now()
);

create index if not exists idx_respuestas_ticket on public.respuestas (ticket_id);

create table if not exists public.sesiones (
  id           uuid primary key default gen_random_uuid(),
  usuario_id   uuid not null references public.usuarios(id) on delete cascade,
  refresh_hash text not null unique,
  expira_en    timestamptz not null,
  revocada     boolean not null default false,
  user_agent   text,
  creado_en    timestamptz not null default now()
);

create index if not exists idx_sesiones_usuario on public.sesiones (usuario_id);
create index if not exists idx_sesiones_hash on public.sesiones (refresh_hash);

create table if not exists public.ejecuciones_lote (
  id             uuid primary key default gen_random_uuid(),
  total          integer not null,
  total_alta     integer not null,
  total_revision integer not null,
  resultados     jsonb not null,
  duracion_ms    integer not null,
  nombre_archivo text,
  creado_en      timestamptz not null default now()
);
