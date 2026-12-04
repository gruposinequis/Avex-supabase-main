-- AVEX · Funciones que usa la web.

-- Quién soy y qué puedo hacer. Null si la cuenta no está habilitada.
create or replace function public.mi_perfil() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'nombre', nombre, 'email', email,
                            'oficina', puede_oficina or es_admin, 'tv', puede_tv or puede_oficina or es_admin,
                            'trabajo', puede_trabajo, 'admin', es_admin)
    from personas where email = (auth.jwt() ->> 'email')::citext and activo
$$;

-- Datos mínimos de una tarea para fichar desde su QR, aunque no sea mía:
-- un compañero habilitado puede colaborar (como en el sistema anterior).
create or replace function public.tarea_para_fichar(p_tarea uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from personas where id = mi_persona_id() and puede_trabajo) then
    (select jsonb_build_object('id', t.id, 'titulo', t.titulo, 'codigo', t.codigo, 'descripcion', t.descripcion,
                               'estado', t.estado, 'motivo_bloqueo', t.motivo_bloqueo,
                               'ot', o.numero, 'matricula', o.matricula,
                               'responsable_id', t.responsable_id,
                               'depende_de_titulo', d.titulo, 'depende_de_estado', d.estado)
       from tareas t
       left join ordenes_trabajo o on o.id = t.ot_id
       left join tareas d on d.id = t.depende_de
      where t.id = p_tarea)
  end
$$;

revoke execute on function public.mi_perfil() from anon;
revoke execute on function public.tarea_para_fichar(uuid) from anon;
