-- AVEX · Stock de consumibles y trazabilidad de repuestos.
--
-- * articulos: catálogo de lo que se repite (consumibles, herramientas, repuestos
--   comunes). Sirve para autocompletar y, si controla_stock, lleva existencias.
-- * movimientos_stock: entradas, salidas y ajustes. No se editan ni se borran:
--   un error se corrige con un ajuste, así queda la historia completa.
-- * materiales: suma origen (cliente / compra / stock) y trazabilidad del
--   repuesto (S/N, lote, certificado, quién lo recibió). El taller no tiene pañol:
--   los repuestos los trae el cliente o se consiguen para esa OT.
-- * tareas.requiere_materiales queda en desuso: ahora lo dice la lista de materiales.

comment on column tareas.requiere_materiales is 'En desuso desde 007: la tarea requiere materiales si tiene filas en materiales.';

-- ================================================================ Catálogo
create table articulos (
  id             uuid primary key default gen_random_uuid(),
  clase          text not null default 'Consumible' check (clase in ('Repuesto', 'Consumible', 'Herramienta')),
  part_number    text check (length(part_number) <= 60),
  descripcion    text not null check (length(trim(descripcion)) between 1 and 300),
  unidad         text not null default 'u' check (length(trim(unidad)) between 1 and 12),
  controla_stock boolean not null default true,
  stock_minimo   numeric(10,2) not null default 0 check (stock_minimo >= 0),
  ubicacion      text check (length(ubicacion) <= 80),
  activo         boolean not null default true,
  version        integer not null default 1,
  actualizado_en timestamptz not null default now()
);
create unique index articulos_unico on articulos (lower(coalesce(part_number, '')), lower(trim(descripcion)));
create trigger articulos_version before update on articulos for each row execute function controlar_version();

-- ================================================================ Movimientos
create table movimientos_stock (
  id             uuid primary key default gen_random_uuid(),
  articulo_id    uuid not null references articulos(id) on delete restrict,
  tipo           text not null check (tipo in ('Entrada', 'Salida', 'Ajuste')),
  cantidad       numeric(10,2) not null check (cantidad <> 0 and (tipo = 'Ajuste' or cantidad > 0)),
  lote           text check (length(lote) <= 60),
  vencimiento    date,
  origen         text check (length(origen) <= 160),      -- proveedor o cliente (entradas)
  certificado    text check (length(certificado) <= 120),  -- remito, CofC, 8130-3…
  ot_id          uuid references ordenes_trabajo(id) on delete set null,
  tarea_id       uuid references tareas(id) on delete set null,
  material_id    uuid references materiales(id) on delete set null,
  observacion    text check (length(observacion) <= 500),
  registrado_por uuid references personas(id),
  fecha          timestamptz not null default now(),
  check (tipo <> 'Ajuste' or length(trim(coalesce(observacion, ''))) > 0)
);
create index on movimientos_stock (articulo_id, lote);
create index on movimientos_stock (ot_id);
create index on movimientos_stock (fecha desc);

create or replace function public.saldo_articulo(p_articulo uuid, p_lote text default null) returns numeric
language sql stable as $$
  select coalesce(sum(case when tipo = 'Salida' then -cantidad else cantidad end), 0)
    from movimientos_stock
   where articulo_id = p_articulo and (p_lote is null or lote is not distinct from p_lote)
$$;

-- Completa datos, impide dejar el stock negativo y, si la salida es para un
-- material de la OT, lo marca entregado.
create or replace function public.validar_movimiento() returns trigger
language plpgsql as $$
declare
  a articulos;
  m materiales;
  queda numeric;
begin
  select * into a from articulos where id = new.articulo_id for update;   -- serializa movimientos del mismo artículo
  if not a.controla_stock then
    raise exception '"%" no lleva stock. Activá "controla stock" en el artículo.', a.descripcion using errcode = '23514';
  end if;
  new.lote := nullif(trim(new.lote), '');
  new.registrado_por := coalesce(new.registrado_por, mi_persona_id());
  new.fecha := coalesce(new.fecha, now());
  if new.material_id is not null then
    select * into m from materiales where id = new.material_id;
    new.tarea_id := coalesce(new.tarea_id, m.tarea_id);
    new.ot_id := coalesce(new.ot_id, m.ot_id);
  end if;
  if new.tarea_id is not null and new.ot_id is null then
    select ot_id into new.ot_id from tareas where id = new.tarea_id;
  end if;
  if new.tipo = 'Salida' or new.cantidad < 0 then
    if new.lote is null and exists (select 1 from movimientos_stock where articulo_id = new.articulo_id and lote is not null) then
      raise exception '"%" se guarda por lote: elegí de qué lote sale.', a.descripcion using errcode = '23514';
    end if;
    queda := saldo_articulo(new.articulo_id, new.lote) - abs(new.cantidad);
    if queda < 0 then
      raise exception 'No alcanza el stock de "%"%: hay %, querés sacar %.', a.descripcion,
        coalesce(' (lote ' || new.lote || ')', ''), queda + abs(new.cantidad), abs(new.cantidad)
        using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger movimientos_validar before insert on movimientos_stock for each row execute function validar_movimiento();

create or replace function public.entregar_material() returns trigger
language plpgsql as $$
begin
  if new.tipo = 'Salida' and new.material_id is not null then
    update materiales set estado = 'Entregado', origen = 'Stock', articulo_id = new.articulo_id,
                          lote = coalesce(lote, new.lote)
     where id = new.material_id and estado <> 'Entregado';
  end if;
  return null;
end $$;
create trigger movimientos_entregar after insert on movimientos_stock for each row execute function entregar_material();

-- ================================================================ Materiales: origen y trazabilidad
alter table materiales
  add column articulo_id  uuid references articulos(id) on delete set null,
  add column origen       text check (origen in ('Cliente', 'Compra', 'Stock')),
  add column numero_serie text check (length(numero_serie) <= 60),
  add column lote         text check (length(lote) <= 60),
  add column certificado  text check (length(certificado) <= 120),
  add column recibido_por uuid references personas(id),
  add column recibido_en  timestamptz;
create index on materiales (articulo_id);

-- Quién y cuándo lo recibió, automático al pasar a Recibido.
create or replace function public.completar_material() returns trigger
language plpgsql as $$
begin
  if new.tarea_id is not null and new.ot_id is null then
    select ot_id into new.ot_id from tareas where id = new.tarea_id;
  end if;
  if tg_op = 'INSERT' and new.solicitado_por is null then new.solicitado_por := mi_persona_id(); end if;
  if new.estado in ('Recibido', 'Entregado') and new.recibido_en is null
     and (tg_op = 'INSERT' or old.estado not in ('Recibido', 'Entregado')) then
    new.recibido_en := now();
    new.recibido_por := coalesce(new.recibido_por, mi_persona_id());
  end if;
  return new;
end $$;

-- ================================================================ Vistas
-- Existencia por lote (sólo lo que queda), para elegir de dónde sacar.
create or replace view public.stock_lotes with (security_invoker = true) as
select articulo_id, lote, max(vencimiento) as vencimiento,
       sum(case when tipo = 'Salida' then -cantidad else cantidad end) as existencia
  from movimientos_stock
 group by articulo_id, lote
having sum(case when tipo = 'Salida' then -cantidad else cantidad end) > 0;

create or replace view public.stock_actual with (security_invoker = true) as
select a.*,
       coalesce(s.existencia, 0) as existencia,
       a.controla_stock and a.activo and coalesce(s.existencia, 0) <= a.stock_minimo as bajo_minimo,
       v.proximo_vencimiento
  from articulos a
  left join (select articulo_id, sum(case when tipo = 'Salida' then -cantidad else cantidad end) as existencia
               from movimientos_stock group by articulo_id) s on s.articulo_id = a.id
  left join (select articulo_id, min(vencimiento) as proximo_vencimiento
               from stock_lotes group by articulo_id) v on v.articulo_id = a.id;

-- ================================================================ Permisos
alter table articulos         enable row level security;
alter table movimientos_stock enable row level security;

-- Todos ven el catálogo (para pedir); Compras y Oficina lo mantienen.
create policy articulos_ver on articulos for select to authenticated using (mi_persona_id() is not null);
create policy articulos_gestionar on articulos for all to authenticated using (es_compras()) with check (es_compras());
-- Los movimientos sólo se agregan: ni update ni delete.
create policy movimientos_ver on movimientos_stock for select to authenticated using (mi_persona_id() is not null);
create policy movimientos_registrar on movimientos_stock for insert to authenticated with check (es_compras());

grant select, insert, update, delete on articulos to authenticated;
grant select, insert on movimientos_stock to authenticated;
grant select on public.stock_actual, public.stock_lotes to authenticated;
grant execute on function public.saldo_articulo(uuid, text) to authenticated;

create trigger aud_articulos after insert or update or delete on articulos for each row execute function auditar();
