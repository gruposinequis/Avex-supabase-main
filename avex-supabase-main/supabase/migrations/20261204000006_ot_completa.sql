-- AVEX · OT completa: ficha técnica de aeronaves, datos de ingreso de la OT,
-- horas estimadas (RT y Oficina Técnica), trabajos de terceros, inspección,
-- materiales y compras. Roles nuevos: RT, inspector y compras.

-- ================================================================= Roles
alter table personas
  add column es_rt          boolean not null default false,  -- estima horas (MH RT)
  add column es_inspector   boolean not null default false,  -- firma "Insp." de las tareas
  add column puede_compras  boolean not null default false;  -- compra consumibles y herramientas

create or replace function public.es_rt() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select es_rt from personas where email = (auth.jwt() ->> 'email')::citext and activo), false)
$$;
create or replace function public.es_inspector() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select es_inspector from personas where email = (auth.jwt() ->> 'email')::citext and activo), false)
$$;
create or replace function public.es_compras() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select puede_compras or puede_oficina or es_admin from personas
                   where email = (auth.jwt() ->> 'email')::citext and activo), false)
$$;
-- Consulta directa a la base (SQL Editor, importador): sin usuario de la web.
create or replace function public.sin_usuario_web() returns boolean
language sql stable as $$ select coalesce(auth.jwt() ->> 'email', '') = '' $$;

-- El inspector, el RT y Compras ven todas las tareas.
create or replace function public.puede_ver_tarea(p_tarea uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select es_tv() or es_inspector() or es_rt() or es_compras() or exists (
    select 1 from tareas t where t.id = p_tarea and (
      t.responsable_id = mi_persona_id() or
      exists (select 1 from tarea_ayudantes a where a.tarea_id = t.id and a.persona_id = mi_persona_id())))
$$;

create or replace function public.mi_perfil() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'nombre', nombre, 'email', email,
                            'oficina', puede_oficina or es_admin, 'tv', puede_tv or puede_oficina or es_admin,
                            'trabajo', puede_trabajo, 'admin', es_admin,
                            'rt', es_rt, 'inspector', es_inspector, 'compras', puede_compras or puede_oficina or es_admin)
    from personas where email = (auth.jwt() ->> 'email')::citext and activo
$$;

-- ============================================================ Clientes
alter table clientes
  add column razon_social text check (length(razon_social) <= 200),
  add column cuit         text check (length(cuit) <= 20),
  add column responsable  text check (length(responsable) <= 120),  -- firma la conformidad de la OT
  add column telefono     text check (length(telefono) <= 60),
  add column email        text check (length(email) <= 120),
  add column direccion    text check (length(direccion) <= 300),
  add column cesa         text check (length(cesa) <= 60);          -- AOC / CESA Nro.

-- ============================================================ Aeronaves
alter table aeronaves
  add column tipo             text check (length(tipo) <= 40),     -- AVION, HELICOPTERO
  add column marca            text check (length(marca) <= 120),
  add column numero_serie     text check (length(numero_serie) <= 60),
  add column anio_fabricacion smallint check (anio_fabricacion between 1900 and 2100),
  add column cert_tipo        text check (length(cert_tipo) <= 40),
  add column categoria        text check (length(categoria) <= 40),
  add column explotador_id    uuid references clientes(id),       -- si no es el propietario
  add column notas            text check (length(notas) <= 2000);

-- Motores y hélices. La posición 1 es IZQ/CEN, la 2 DER.
create table componentes (
  id            uuid primary key default gen_random_uuid(),
  matricula     text not null references aeronaves(matricula) on update cascade on delete cascade,
  clase         text not null check (clase in ('motor', 'helice')),
  posicion      smallint not null check (posicion between 1 and 4),
  tipo          text check (length(tipo) <= 60),                  -- TURBORREACTOR, ALTERNATIVO…
  marca         text check (length(marca) <= 120),
  modelo        text check (length(modelo) <= 120),
  part_number   text check (length(part_number) <= 60),
  numero_serie  text check (length(numero_serie) <= 60),
  anio_fabricacion smallint check (anio_fabricacion between 1900 and 2100),
  cert_tipo     text check (length(cert_tipo) <= 40),
  tbo           text check (length(tbo) <= 60),                   -- horas / años o NIL
  unique (matricula, clase, posicion)
);

-- Documentación técnica que se cita en las etiquetas de historial.
create table manuales (
  id          uuid primary key default gen_random_uuid(),
  matricula   text not null references aeronaves(matricula) on update cascade on delete cascade,
  nombre      text not null check (length(nombre) between 1 and 200),
  part_number text check (length(part_number) <= 60),
  revision    text check (length(revision) <= 30),
  fecha       date
);
create index on manuales (matricula);

-- ============================================================ OT
alter table ordenes_trabajo
  add column fecha_entrada         date,
  add column fecha_salida_estimada date,
  add column fecha_salida          date,
  add column horas_totales         numeric(9,1) check (horas_totales >= 0),   -- célula al ingreso (TT)
  add column ciclos_totales        integer check (ciclos_totales >= 0),
  add column intervalo_plan        text check (length(intervalo_plan) <= 500),
  add column mecanico_id           uuid references personas(id),
  add column inspector_id          uuid references personas(id),
  add column oficina_id            uuid references personas(id),
  add check (fecha_salida_estimada is null or fecha_entrada is null or fecha_salida_estimada >= fecha_entrada);

-- Horas y ciclos de cada motor/hélice al ingreso (cambian en cada OT).
create table ot_componentes (
  ot_id          uuid not null references ordenes_trabajo(id) on delete cascade,
  componente_id  uuid not null references componentes(id) on delete cascade,
  horas_totales  numeric(9,1) check (horas_totales >= 0),
  ciclos_totales integer check (ciclos_totales >= 0),
  desde_overhaul text check (length(desde_overhaul) <= 30),        -- SMOH
  primary key (ot_id, componente_id)
);

-- Talleres que hacen trabajos tercerizados (WO-01C).
create table talleres_terceros (
  id          uuid primary key default gen_random_uuid(),
  nombre      text not null unique check (length(trim(nombre)) between 1 and 160),
  codigo_anac text check (length(codigo_anac) <= 30)
);

-- ============================================================ Tareas
alter table tareas
  add column item               smallint check (item between 1 and 999),        -- orden en la OT
  add column referencia         text check (length(referencia) <= 120),         -- TASK 25-60-00-210
  add column mh_rt              numeric(6,2) check (mh_rt >= 0),                -- estimación del RT
  add column mh_oficina         numeric(6,2) check (mh_oficina >= 0),           -- estimación de Oficina Técnica
  add column taller_tercero_id  uuid references talleres_terceros(id),
  add column inspeccionado_por  uuid references personas(id),
  add column inspeccionado_en   timestamptz,
  add column observacion_inspeccion text check (length(observacion_inspeccion) <= 1000),
  add check ((inspeccionado_por is null) = (inspeccionado_en is null)),
  add check (taller_tercero_id is null or terceros);

-- MH RT sólo lo pone el RT; la inspección sólo con inspeccionar_tarea().
create or replace function public.proteger_tarea_ot() returns trigger
language plpgsql as $$
begin
  if sin_usuario_web() then return new; end if;
  if tg_op = 'INSERT' then
    if new.mh_rt is not null and not (es_rt() or es_admin()) then
      raise exception 'Las horas estimadas del RT las carga el RT.';
    end if;
    if new.inspeccionado_en is not null then
      raise exception 'La inspección se registra con "Inspeccionar".';
    end if;
    return new;
  end if;
  if new.mh_rt is distinct from old.mh_rt and not (es_rt() or es_admin()) then
    raise exception 'Las horas estimadas del RT las carga el RT.';
  end if;
  if (new.inspeccionado_por, new.inspeccionado_en, new.observacion_inspeccion)
     is distinct from (old.inspeccionado_por, old.inspeccionado_en, old.observacion_inspeccion)
     and coalesce(current_setting('avex.inspeccion', true), '') <> 'si' then
    raise exception 'La inspección se registra con "Inspeccionar".';
  end if;
  return new;
end $$;
create trigger tareas_ot before insert or update on tareas for each row execute function proteger_tarea_ot();
-- El RT edita tareas (para cargar sus horas) aunque no tenga Oficina.
create policy tareas_rt on tareas for update to authenticated using (es_rt()) with check (es_rt());

-- Firma "Insp." de la WO-01B / WO-02.
create or replace function public.inspeccionar_tarea(p_tarea uuid, p_version int, p_observacion text default null) returns tareas
language plpgsql security definer set search_path = public as $$
declare t tareas;
begin
  if not es_inspector() then raise exception 'Sólo el inspector puede firmar la inspección.'; end if;
  select * into t from tareas where id = p_tarea for update;
  if not found then raise exception 'La tarea ya no existe. Actualizá la lista.'; end if;
  if t.version <> p_version then
    raise exception 'La tarea cambió. Actualizá la lista antes de inspeccionarla.' using errcode = '40001';
  end if;
  if t.estado <> 'Terminada' then raise exception 'Sólo se inspeccionan tareas terminadas.'; end if;
  if t.inspeccionado_en is not null then return t; end if;
  perform set_config('avex.inspeccion', 'si', true);
  update tareas set inspeccionado_por = mi_persona_id(), inspeccionado_en = now(),
                    observacion_inspeccion = nullif(trim(coalesce(p_observacion, '')), '')
   where id = p_tarea returning * into t;
  perform set_config('avex.inspeccion', '', true);
  return t;
end $$;

-- ============================================================ Materiales y compras
-- Una sola lista: lo que figura en el "Listado de materiales" de la OT y lo que hay
-- que comprar (repuestos, consumibles, herramientas). Compras ve lo pendiente.
create table materiales (
  id             uuid primary key default gen_random_uuid(),
  ot_id          uuid references ordenes_trabajo(id) on delete cascade,
  tarea_id       uuid references tareas(id) on delete set null,
  clase          text not null default 'Repuesto' check (clase in ('Repuesto', 'Consumible', 'Herramienta')),
  part_number    text check (length(part_number) <= 60),
  descripcion    text not null check (length(trim(descripcion)) between 1 and 300),
  cantidad       numeric(10,2) not null default 1 check (cantidad > 0),
  unidad         text not null default 'u' check (length(unidad) <= 12),
  observacion    text check (length(observacion) <= 500),
  estado         text not null default 'A pedir'
                 check (estado in ('A pedir', 'Pedido', 'Recibido', 'Entregado', 'En stock', 'Cancelado')),
  proveedor      text check (length(proveedor) <= 160),
  fecha_estimada date,                                    -- llegada prevista
  solicitado_por uuid references personas(id),
  solicitado_en  timestamptz not null default now(),
  version        integer not null default 1,
  actualizado_en timestamptz not null default now(),
  check (ot_id is not null or tarea_id is not null or clase <> 'Repuesto')
);
create index on materiales (ot_id);
create index on materiales (tarea_id);
create index on materiales (estado) where estado not in ('Entregado', 'Cancelado', 'En stock');
create trigger materiales_version before update on materiales for each row execute function controlar_version();

-- El material toma la OT de su tarea.
create or replace function public.completar_material() returns trigger
language plpgsql as $$
begin
  if new.tarea_id is not null and new.ot_id is null then
    select ot_id into new.ot_id from tareas where id = new.tarea_id;
  end if;
  if tg_op = 'INSERT' and new.solicitado_por is null then new.solicitado_por := mi_persona_id(); end if;
  return new;
end $$;
create trigger materiales_completar before insert or update on materiales for each row execute function completar_material();

-- ============================================================ Permisos
alter table componentes       enable row level security;
alter table manuales          enable row level security;
alter table ot_componentes    enable row level security;
alter table talleres_terceros enable row level security;
alter table materiales        enable row level security;

create policy componentes_ver on componentes for select to authenticated using (mi_persona_id() is not null);
create policy componentes_oficina on componentes for all to authenticated using (es_oficina()) with check (es_oficina());
create policy manuales_ver on manuales for select to authenticated using (mi_persona_id() is not null);
create policy manuales_oficina on manuales for all to authenticated using (es_oficina()) with check (es_oficina());
create policy ot_comp_ver on ot_componentes for select to authenticated using (mi_persona_id() is not null);
create policy ot_comp_oficina on ot_componentes for all to authenticated using (es_oficina()) with check (es_oficina());
create policy talleres_ver on talleres_terceros for select to authenticated using (mi_persona_id() is not null);
create policy talleres_oficina on talleres_terceros for all to authenticated using (es_oficina()) with check (es_oficina());

create policy materiales_ver on materiales for select to authenticated using (mi_persona_id() is not null);
-- Cualquiera que trabaja puede pedir algo para una tarea que ve; Oficina y Compras, lo que sea.
create policy materiales_pedir on materiales for insert to authenticated with check (
  es_compras() or (estado = 'A pedir' and tarea_id is not null and puede_ver_tarea(tarea_id)));
create policy materiales_gestionar on materiales for update to authenticated using (es_compras()) with check (es_compras());
create policy materiales_borrar on materiales for delete to authenticated using (es_oficina());

grant select, insert, update, delete on componentes, manuales, ot_componentes, talleres_terceros, materiales to authenticated;
grant execute on function public.es_rt(), public.es_inspector(), public.es_compras(), public.sin_usuario_web(),
  public.inspeccionar_tarea(uuid, int, text) to authenticated;
revoke execute on function public.inspeccionar_tarea(uuid, int, text) from anon;

create trigger aud_componentes after insert or update or delete on componentes       for each row execute function auditar();
create trigger aud_manuales    after insert or update or delete on manuales          for each row execute function auditar();
create trigger aud_talleres    after insert or update or delete on talleres_terceros for each row execute function auditar();
create trigger aud_materiales  after insert or update or delete on materiales        for each row execute function auditar();

-- ============================================================ Horas reales
-- MH reales por tarea (suma de todas las personas). security_invoker: el
-- mecánico ve sólo las suyas, Oficina todas.
create or replace view public.horas_tarea with (security_invoker = true) as
select tarea_id, round(sum(extract(epoch from hasta - desde)) / 3600, 2) as mh_real
  from intervalos where tipo = 'TAREA' and tarea_id is not null
 group by tarea_id;
grant select on public.horas_tarea to authenticated;
