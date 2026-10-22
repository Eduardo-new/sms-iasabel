-- SMS IASABEL: esquema inicial (borrador v0.1)
-- Ejecutar en el SQL Editor de Supabase o con la CLI (supabase db push).
-- Los catálogos sembrados al final son supuestos por confirmar (ver docs/modelo-datos.md).

-- ============================================================
-- 1. Catálogos
-- ============================================================

create table public.roles (
  id          serial primary key,
  nombre      text not null unique,
  descripcion text
);

create table public.departamentos (
  id     serial primary key,
  nombre text not null unique
);

create table public.ubicaciones (
  id     serial primary key,
  nombre text not null unique,
  tipo   text
);

create table public.categorias_peligro (
  id          serial primary key,
  nombre      text not null unique,
  descripcion text
);

create table public.probabilidades (
  id          serial primary key,
  valor       int  not null unique check (valor between 1 and 5),
  descripcion text not null
);

create table public.severidades (
  id          serial primary key,
  letra       char(1) not null unique check (letra in ('A','B','C','D','E')),
  descripcion text not null
);

-- ============================================================
-- 2. Usuarios (perfil ligado a Supabase Auth)
-- ============================================================

create table public.usuarios (
  id               uuid primary key references auth.users (id) on delete restrict,
  nombre_completo  text not null,
  cedula           text unique,
  correo           text not null unique,
  cargo            text,
  rol_id           int  not null references public.roles (id),
  departamento_id  int  references public.departamentos (id),
  activo           boolean not null default true,
  creado_en        timestamptz not null default now()
);

-- ============================================================
-- 3. Reportes, evaluación y seguimiento
-- ============================================================

create sequence public.seq_reportes_peligro;

create table public.reportes_peligro (
  id            uuid primary key default gen_random_uuid(),
  codigo        text not null unique default (
                  'RP-' || to_char(now(), 'YYYY') || '-' ||
                  lpad(nextval('public.seq_reportes_peligro')::text, 4, '0')
                ),
  fecha_evento  timestamptz not null,
  -- Se guarda siempre quién reporta (para poder ver su propio reporte);
  -- cuando anonimo = true, las vistas de consulta deben ocultarlo.
  reportante_id uuid not null references public.usuarios (id),
  anonimo       boolean not null default false,
  ubicacion_id  int  not null references public.ubicaciones (id),
  categoria_id  int  not null references public.categorias_peligro (id),
  descripcion   text not null,
  estado        text not null default 'recibido'
                check (estado in ('recibido','en_evaluacion','en_mitigacion','cerrado','archivado')),
  archivado_en  timestamptz,
  creado_en     timestamptz not null default now(),
  check ((estado = 'archivado') = (archivado_en is not null))
);

create table public.adjuntos (
  id           uuid primary key default gen_random_uuid(),
  reporte_id   uuid not null references public.reportes_peligro (id) on delete restrict,
  ruta_archivo text not null,   -- ruta dentro de Supabase Storage
  tipo_mime    text,
  creado_en    timestamptz not null default now()
);

create table public.evaluaciones_riesgo (
  id                  uuid primary key default gen_random_uuid(),
  reporte_id          uuid not null references public.reportes_peligro (id) on delete restrict,
  probabilidad_id     int  not null references public.probabilidades (id),
  severidad_id        int  not null references public.severidades (id),
  indice_riesgo       text,   -- lo calcula el trigger (ej. '4B')
  nivel_tolerabilidad text,   -- lo calcula el trigger
  evaluador_id        uuid not null references public.usuarios (id),
  fecha               timestamptz not null default now()
);

create table public.acciones_mitigacion (
  id             uuid primary key default gen_random_uuid(),
  evaluacion_id  uuid not null references public.evaluaciones_riesgo (id) on delete restrict,
  descripcion    text not null,
  responsable_id uuid not null references public.usuarios (id),
  fecha_limite   date not null,
  estado         text not null default 'pendiente'
                 check (estado in ('pendiente','en_progreso','completada','cancelada')),
  cerrada_en     timestamptz,
  creado_en      timestamptz not null default now()
);

create table public.seguimientos (
  id         uuid primary key default gen_random_uuid(),
  accion_id  uuid not null references public.acciones_mitigacion (id) on delete restrict,
  usuario_id uuid not null references public.usuarios (id),
  comentario text not null,
  avance_pct int  not null check (avance_pct between 0 and 100),
  fecha      timestamptz not null default now()
);

create table public.notificaciones (
  id         uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references public.usuarios (id),
  mensaje    text not null,
  leida      boolean not null default false,
  fecha      timestamptz not null default now()
);

create table public.auditoria_log (
  id                uuid primary key default gen_random_uuid(),
  usuario_id        uuid,   -- sin FK: el registro debe sobrevivir a cualquier cambio de usuarios
  accion            text not null,   -- INSERT, UPDATE, DELETE
  tabla             text not null,
  registro_id       uuid,
  datos_anteriores  jsonb,
  datos_nuevos      jsonb,
  fecha             timestamptz not null default now()
);

create index on public.reportes_peligro (estado);
create index on public.reportes_peligro (reportante_id);
create index on public.evaluaciones_riesgo (reporte_id);
create index on public.acciones_mitigacion (responsable_id, estado);
create index on public.seguimientos (accion_id);
create index on public.auditoria_log (tabla, registro_id);

-- ============================================================
-- 4. Cálculo del índice de riesgo
-- ============================================================
-- Regla simplificada (AJUSTAR a la matriz institucional del Doc. 9859):
-- producto = probabilidad (1-5) x peso de severidad (A=5 ... E=1)
--   >= 15  -> intolerable
--   5 a 14 -> tolerable_con_mitigacion
--   <= 4   -> aceptable

create function public.calcular_riesgo() returns trigger
language plpgsql as $$
declare
  v_prob int;
  v_letra char(1);
  v_peso int;
  v_producto int;
begin
  select valor into v_prob  from public.probabilidades where id = new.probabilidad_id;
  select letra into v_letra from public.severidades    where id = new.severidad_id;
  v_peso := 6 - (ascii(v_letra) - ascii('A') + 1);   -- A=5, B=4, C=3, D=2, E=1
  v_producto := v_prob * v_peso;

  new.indice_riesgo := v_prob::text || v_letra;
  new.nivel_tolerabilidad := case
    when v_producto >= 15 then 'intolerable'
    when v_producto >= 5  then 'tolerable_con_mitigacion'
    else 'aceptable'
  end;
  return new;
end;
$$;

create trigger trg_calcular_riesgo
before insert or update of probabilidad_id, severidad_id on public.evaluaciones_riesgo
for each row execute function public.calcular_riesgo();

-- ============================================================
-- 5. Auditoría automática (valor anterior y nuevo de cada cambio)
-- ============================================================

create function public.registrar_auditoria() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.auditoria_log (usuario_id, accion, tabla, registro_id, datos_anteriores, datos_nuevos)
  values (
    auth.uid(),
    tg_op,
    tg_table_name,
    coalesce((to_jsonb(new) ->> 'id')::uuid, (to_jsonb(old) ->> 'id')::uuid),
    case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end;
$$;

create trigger aud_usuarios            after insert or update or delete on public.usuarios            for each row execute function public.registrar_auditoria();
create trigger aud_reportes_peligro    after insert or update or delete on public.reportes_peligro    for each row execute function public.registrar_auditoria();
create trigger aud_evaluaciones_riesgo after insert or update or delete on public.evaluaciones_riesgo for each row execute function public.registrar_auditoria();
create trigger aud_acciones_mitigacion after insert or update or delete on public.acciones_mitigacion for each row execute function public.registrar_auditoria();
create trigger aud_seguimientos        after insert or update or delete on public.seguimientos        for each row execute function public.registrar_auditoria();

-- ============================================================
-- 6. Seguridad por filas (RLS)
-- ============================================================

create function public.rol_actual() returns text
language sql stable security definer set search_path = public as $$
  select r.nombre
  from public.usuarios u
  join public.roles r on r.id = u.rol_id
  where u.id = auth.uid() and u.activo
$$;

alter table public.roles               enable row level security;
alter table public.departamentos       enable row level security;
alter table public.ubicaciones         enable row level security;
alter table public.categorias_peligro  enable row level security;
alter table public.probabilidades      enable row level security;
alter table public.severidades         enable row level security;
alter table public.usuarios            enable row level security;
alter table public.reportes_peligro    enable row level security;
alter table public.adjuntos            enable row level security;
alter table public.evaluaciones_riesgo enable row level security;
alter table public.acciones_mitigacion enable row level security;
alter table public.seguimientos        enable row level security;
alter table public.notificaciones      enable row level security;
alter table public.auditoria_log       enable row level security;

-- Catálogos: lectura para cualquier usuario autenticado, escritura solo administrador
do $$
declare t text;
begin
  foreach t in array array['roles','departamentos','ubicaciones','categorias_peligro','probabilidades','severidades']
  loop
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_lectura', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.rol_actual() = ''administrador'') with check (public.rol_actual() = ''administrador'')', t || '_admin', t);
  end loop;
end $$;

-- Usuarios
create policy usuarios_propio on public.usuarios
  for select to authenticated using (id = auth.uid());
create policy usuarios_lectura_gestion on public.usuarios
  for select to authenticated using (public.rol_actual() in ('administrador','gerente_sms'));
create policy usuarios_admin on public.usuarios
  for all to authenticated
  using (public.rol_actual() = 'administrador')
  with check (public.rol_actual() = 'administrador');

-- Reportes de peligro
create policy reportes_insertar on public.reportes_peligro
  for insert to authenticated with check (reportante_id = auth.uid());
create policy reportes_propios on public.reportes_peligro
  for select to authenticated using (reportante_id = auth.uid());
create policy reportes_lectura_gestion on public.reportes_peligro
  for select to authenticated
  using (public.rol_actual() in ('administrador','gerente_sms','supervisor','auditor'));
create policy reportes_actualizar on public.reportes_peligro
  for update to authenticated
  using (public.rol_actual() in ('administrador','gerente_sms'))
  with check (public.rol_actual() in ('administrador','gerente_sms'));

-- Adjuntos (siguen la visibilidad del reporte)
create policy adjuntos_lectura on public.adjuntos
  for select to authenticated
  using (exists (select 1 from public.reportes_peligro r where r.id = reporte_id));
create policy adjuntos_insertar on public.adjuntos
  for insert to authenticated
  with check (exists (select 1 from public.reportes_peligro r
                      where r.id = reporte_id and r.reportante_id = auth.uid()));

-- Evaluaciones de riesgo
create policy evaluaciones_lectura on public.evaluaciones_riesgo
  for select to authenticated
  using (public.rol_actual() in ('administrador','gerente_sms','supervisor','auditor'));
create policy evaluaciones_escritura on public.evaluaciones_riesgo
  for all to authenticated
  using (public.rol_actual() in ('administrador','gerente_sms'))
  with check (public.rol_actual() in ('administrador','gerente_sms') and evaluador_id = auth.uid());

-- Acciones de mitigación
create policy acciones_lectura on public.acciones_mitigacion
  for select to authenticated
  using (responsable_id = auth.uid()
         or public.rol_actual() in ('administrador','gerente_sms','supervisor','auditor'));
create policy acciones_gestion on public.acciones_mitigacion
  for all to authenticated
  using (public.rol_actual() in ('administrador','gerente_sms'))
  with check (public.rol_actual() in ('administrador','gerente_sms'));
create policy acciones_responsable_actualiza on public.acciones_mitigacion
  for update to authenticated
  using (responsable_id = auth.uid())
  with check (responsable_id = auth.uid());

-- Seguimientos
create policy seguimientos_lectura on public.seguimientos
  for select to authenticated
  using (public.rol_actual() in ('administrador','gerente_sms','supervisor','auditor')
         or exists (select 1 from public.acciones_mitigacion a
                    where a.id = accion_id and a.responsable_id = auth.uid()));
create policy seguimientos_insertar on public.seguimientos
  for insert to authenticated
  with check (usuario_id = auth.uid()
              and (public.rol_actual() in ('administrador','gerente_sms')
                   or exists (select 1 from public.acciones_mitigacion a
                              where a.id = accion_id and a.responsable_id = auth.uid())));

-- Notificaciones
create policy notificaciones_propias on public.notificaciones
  for select to authenticated using (usuario_id = auth.uid());
create policy notificaciones_marcar_leida on public.notificaciones
  for update to authenticated using (usuario_id = auth.uid()) with check (usuario_id = auth.uid());

-- Auditoría: solo lectura para administrador y auditor; nadie edita ni borra
create policy auditoria_lectura on public.auditoria_log
  for select to authenticated using (public.rol_actual() in ('administrador','auditor'));

-- ============================================================
-- 7. Datos iniciales (supuestos por confirmar)
-- ============================================================

insert into public.roles (nombre, descripcion) values
  ('administrador', 'Gestiona usuarios, catálogos y configuración'),
  ('gerente_sms',   'Gerente de seguridad operacional: evalúa riesgos y asigna acciones'),
  ('supervisor',    'Consulta tableros y seguimiento de su área'),
  ('reportante',    'Personal operativo que registra reportes de peligro'),
  ('auditor',       'Consulta reportes, evaluaciones y bitácora de auditoría');

insert into public.probabilidades (valor, descripcion) values
  (5, 'Frecuente'),
  (4, 'Ocasional'),
  (3, 'Remoto'),
  (2, 'Improbable'),
  (1, 'Sumamente improbable');

insert into public.severidades (letra, descripcion) values
  ('A', 'Catastrófico'),
  ('B', 'Peligroso'),
  ('C', 'Grave'),
  ('D', 'Leve'),
  ('E', 'Insignificante');
