-- AVEX · Quién ve y cambia qué (RLS). Reemplaza authorize_, taskMember_ y la hoja Accesos.
-- La identidad sale del login de Google de Supabase Auth: el email del token.
-- En Supabase: Authentication → Providers → habilitar Google y DESHABILITAR Email,
-- así sólo entran cuentas verificadas por Google.

create or replace function public.mi_persona_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from personas
  where email = (auth.jwt() ->> 'email')::citext and activo
$$;

create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select es_admin from personas
                   where email = (auth.jwt() ->> 'email')::citext and activo), false)
$$;

create or replace function public.es_oficina() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select puede_oficina or es_admin from personas
                   where email = (auth.jwt() ->> 'email')::citext and activo), false)
$$;

create or replace function public.es_tv() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select puede_tv or puede_oficina or es_admin from personas
                   where email = (auth.jwt() ->> 'email')::citext and activo), false)
$$;

-- Ver una tarea: Oficina y TV todas; un operario, las suyas (responsable o ayudante).
create or replace function public.puede_ver_tarea(p_tarea uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select es_tv() or exists (
    select 1 from tareas t where t.id = p_tarea and (
      t.responsable_id = mi_persona_id() or
      exists (select 1 from tarea_ayudantes a where a.tarea_id = t.id and a.persona_id = mi_persona_id())))
$$;

-- Nada para usuarios sin login.
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon;

alter table personas          enable row level security;
alter table legajos           enable row level security;
alter table legajo_documentos enable row level security;
alter table clientes          enable row level security;
alter table aeronaves         enable row level security;
alter table contador_ot       enable row level security;
alter table ordenes_trabajo   enable row level security;
alter table tareas            enable row level security;
alter table tarea_ayudantes   enable row level security;
alter table reprogramaciones  enable row level security;
alter table movimientos       enable row level security;
alter table estado_reloj      enable row level security;
alter table relojes_abiertos  enable row level security;
alter table intervalos        enable row level security;
alter table auditoria         enable row level security;

-- Personal: todos los habilitados ven nombres (para mostrar responsables); sólo admin edita.
create policy personas_ver on personas for select to authenticated using (mi_persona_id() is not null);
create policy personas_admin on personas for all to authenticated using (es_admin()) with check (es_admin());

-- Legajos y sus documentos: sólo administración.
create policy legajos_admin on legajos for all to authenticated using (es_admin()) with check (es_admin());
create policy legajo_docs_admin on legajo_documentos for all to authenticated using (es_admin()) with check (es_admin());

-- Clientes y OT: todos ven; Oficina edita. Las OT de cliente se crean sólo con crear_ot().
create policy clientes_ver on clientes for select to authenticated using (mi_persona_id() is not null);
create policy clientes_oficina on clientes for update to authenticated using (es_oficina()) with check (es_oficina());
create policy clientes_alta on clientes for insert to authenticated with check (es_oficina());
-- Aeronaves: todos ven; Oficina da de alta y cambia de dueño.
create policy aeronaves_ver on aeronaves for select to authenticated using (mi_persona_id() is not null);
create policy aeronaves_oficina on aeronaves for all to authenticated using (es_oficina()) with check (es_oficina());
-- Contador de OT: Oficina lo ve; sólo administración lo ajusta.
create policy contador_ver on contador_ot for select to authenticated using (es_oficina());
create policy contador_admin on contador_ot for update to authenticated using (es_admin()) with check (es_admin());
create policy ot_ver on ordenes_trabajo for select to authenticated using (mi_persona_id() is not null);
create policy ot_editar on ordenes_trabajo for update to authenticated using (es_oficina()) with check (es_oficina());
create policy ot_interna on ordenes_trabajo for insert to authenticated with check (es_oficina() and tipo = 'interna');

-- Tareas: cada uno ve lo suyo; Oficina crea, edita y borra.
create policy tareas_ver on tareas for select to authenticated using (puede_ver_tarea(id));
create policy tareas_crear on tareas for insert to authenticated with check (es_oficina());
create policy tareas_editar on tareas for update to authenticated using (es_oficina()) with check (es_oficina());
create policy tareas_borrar on tareas for delete to authenticated using (es_oficina());
create policy ayudantes_ver on tarea_ayudantes for select to authenticated using (puede_ver_tarea(tarea_id));
create policy ayudantes_oficina on tarea_ayudantes for all to authenticated using (es_oficina()) with check (es_oficina());
create policy reprog_ver on reprogramaciones for select to authenticated using (es_oficina());

-- Tiempos: cada uno ve lo suyo, Oficina todo. Se escribe sólo con fichar() y compañía.
create policy mov_ver on movimientos for select to authenticated using (persona_id = mi_persona_id() or es_oficina());
create policy estado_ver on estado_reloj for select to authenticated using (persona_id = mi_persona_id() or es_oficina());
create policy abiertos_ver on relojes_abiertos for select to authenticated using (persona_id = mi_persona_id() or es_oficina());
create policy intervalos_ver on intervalos for select to authenticated using (persona_id = mi_persona_id() or es_oficina());

create policy auditoria_ver on auditoria for select to authenticated using (es_oficina());

-- ----------------------------------------------------------- Archivos (Storage)
-- Buckets privados: "tareas" (PDF por tarea: <tarea_id>/<archivo>) y
-- "legajos" (<persona_id>/<archivo>). Límite de 10 MB y tipos permitidos en el bucket.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tareas', 'tareas', false, 10485760, array['application/pdf']),
       ('legajos', 'legajos', false, 10485760, array['application/pdf', 'image/png', 'image/jpeg'])
on conflict (id) do nothing;

create policy tareas_pdf_ver on storage.objects for select to authenticated
  using (bucket_id = 'tareas' and puede_ver_tarea(((storage.foldername(name))[1])::uuid));
create policy tareas_pdf_oficina on storage.objects for insert to authenticated
  with check (bucket_id = 'tareas' and es_oficina());
create policy tareas_pdf_oficina_borrar on storage.objects for delete to authenticated
  using (bucket_id = 'tareas' and es_oficina());
create policy legajos_archivos_admin on storage.objects for all to authenticated
  using (bucket_id = 'legajos' and es_admin()) with check (bucket_id = 'legajos' and es_admin());
