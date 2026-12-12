create table if not exists public.usuarios (
  id            uuid primary key default gen_random_uuid(),
  email         text not null unique,
  nombre        text not null,
  password_hash text not null,
  rol           text not null default 'user' check (rol in ('admin', 'user')),
  activo        boolean not null default true,
  creado_en     timestamptz not null default now()
);

create table if not exists public.tickets (
  id              uuid primary key default gen_random_uuid(),
  titulo          text,
  texto           text not null,
  usuario_id      uuid references public.usuarios(id) on delete set null,
  estado          text not null default 'abierto'
                  check (estado in ('abierto', 'en_proceso', 'resuelto')),
  atendido_manual boolean not null default false,
  creado_en       timestamptz not null default now()
);

create table if not exists public.clasificaciones (
  id             uuid primary key default gen_random_uuid(),
  ticket_id      uuid not null references public.tickets(id) on delete cascade,
  categoria      text not null
                 check (categoria in ('acceso', 'facturacion', 'falla_tecnica', 'otro')),
  prioridad      text not null check (prioridad in ('alta', 'normal')),
  revision       boolean not null default false,
  motivo         text not null,
  fuente         text not null
                 check (fuente in ('gemini', 'local', 'precheck', 'error_ia')),
  intercambio_ia jsonb,
  creado_en      timestamptz not null default now()
);

create index if not exists idx_tickets_usuario on public.tickets (usuario_id);
create index if not exists idx_clasificaciones_ticket on public.clasificaciones (ticket_id);
