-- AVEX · Reglas del taller dentro de la base.
-- Cada función que escribe corre en una transacción: o se guarda todo o nada,
-- y los bloqueos son por fila (por persona, por tarea), no un candado global.

-- ======================================================== Utilidades internas

create or replace function public.actor_email() returns citext
language sql stable as $$
  select coalesce(auth.jwt() ->> 'email', current_user)::citext
$$;

-- Control de versión (antes: el campo "version" con UUID).
-- El front manda en el UPDATE la versión que leyó; si otro la cambió, se rechaza.
create or replace function public.controlar_version() returns trigger
language plpgsql as $$
begin
  if new.version is distinct from old.version then
    raise exception 'El registro cambió mientras lo editabas. Actualizá antes de volver a guardar.'
      using errcode = '40001';
  end if;
  new.version := old.version + 1;
  new.actualizado_en := now();
  return new;
end $$;

create trigger personas_version before update on personas for each row execute function controlar_version();
create trigger legajos_version  before update on legajos  for each row execute function controlar_version();
create trigger tareas_version   before update on tareas   for each row execute function controlar_version();

-- ================================================================ Auditoría
-- Reemplaza Auditoría + _AVEX_AuditoriaBase + los 3 disparadores de Apps Script.
create or replace function public.auditar() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  antes   jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  despues jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  cambios jsonb := '{}';
  campo   text;
  oculto  boolean := tg_table_name = 'legajos';
begin
  for campo in select jsonb_object_keys(coalesce(despues, antes)) loop
    continue when campo in ('version', 'actualizado_en');
    if (antes -> campo) is distinct from (despues -> campo) then
      cambios := cambios || jsonb_build_object(campo,
        case when oculto and campo <> 'persona_id' then '"(dato de legajo modificado)"'::jsonb
             else jsonb_build_object('antes', antes -> campo, 'despues', despues -> campo) end);
    end if;
  end loop;
  if cambios <> '{}' then
    insert into auditoria (actor_email, tabla, registro_id, accion, cambios)
    values (actor_email(), tg_table_name,
            coalesce(coalesce(despues, antes) ->> case when tg_table_name in ('legajos') then 'persona_id'
                                               when tg_table_name = 'tarea_ayudantes' then 'tarea_id'
                                               when tg_table_name = 'aeronaves' then 'matricula'
                                               else 'id' end, tg_table_name),
            tg_op, cambios);
  end if;
  return null;
end $$;

create trigger aud_personas  after insert or update or delete on personas         for each row execute function auditar();
create trigger aud_legajos   after insert or update or delete on legajos          for each row execute function auditar();
create trigger aud_docs      after insert or update or delete on legajo_documentos for each row execute function auditar();
create trigger aud_clientes  after insert or update or delete on clientes         for each row execute function auditar();
create trigger aud_aeronaves after insert or update or delete on aeronaves        for each row execute function auditar();
create trigger aud_contador  after update on contador_ot for each row execute function auditar();
create trigger aud_ot        after insert or update or delete on ordenes_trabajo  for each row execute function auditar();
create trigger aud_tareas    after insert or update or delete on tareas           for each row execute function auditar();
create trigger aud_ayudantes after insert or update or delete on tarea_ayudantes  for each row execute function auditar();

-- ================================================================== Personal

-- Siempre tiene que quedar al menos un administrador activo
-- (antes: info@ fijo en el código).
create or replace function public.proteger_admin() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from personas where es_admin and activo) then
    raise exception 'Tiene que quedar al menos una cuenta administradora activa.';
  end if;
  return null;
end $$;
create trigger personas_admin_minimo after update or delete on personas
  for each row execute function proteger_admin();

-- ==================================================================== Tareas

create or replace function public.validar_tarea() returns trigger
language plpgsql as $$
declare
  ancestro uuid;
  vueltas  int := 0;
  sistema  boolean := coalesce(current_setting('avex.sistema', true), '') = 'si';
  reprog   boolean := coalesce(current_setting('avex.reprogramando', true), '') = 'si';
begin
  -- Tarea nueva: arranca con TO = RT, como en saveTask.
  if tg_op = 'INSERT' and new.legacy_id is null then
    if new.presupuesto_inicio is null or new.presupuesto_fin is null then
      raise exception 'Ingresá las fechas programadas (RT).';
    end if;
    if new.responsable_id is null then
      raise exception 'Elegí una persona registrada como responsable.';
    end if;
    new.programado_inicio := coalesce(new.programado_inicio, new.presupuesto_inicio);
    new.programado_inicio_hora := new.presupuesto_inicio_hora;
    new.programado_fin := coalesce(new.programado_fin, new.presupuesto_fin);
    new.programado_fin_hora := new.presupuesto_fin_hora;
  end if;

  if tg_op = 'UPDATE' and not sistema then
    -- La línea base RT no se toca una vez creada.
    if (new.presupuesto_inicio, new.presupuesto_inicio_hora, new.presupuesto_fin, new.presupuesto_fin_hora)
       is distinct from (old.presupuesto_inicio, old.presupuesto_inicio_hora, old.presupuesto_fin, old.presupuesto_fin_hora)
       and old.presupuesto_inicio is not null then
      raise exception 'Las fechas RT no se modifican. Reprogramá las fechas TO.';
    end if;
    -- Mover TO exige motivo: se hace con reprogramar_tarea().
    if not reprog and old.programado_inicio is not null and
       (new.programado_inicio, new.programado_inicio_hora, new.programado_fin, new.programado_fin_hora, new.dias_planificados)
       is distinct from (old.programado_inicio, old.programado_inicio_hora, old.programado_fin, old.programado_fin_hora, old.dias_planificados) then
      raise exception 'Para cambiar las fechas TO usá Reprogramar e indicá el motivo.';
    end if;
    -- Terminar y fechas reales vienen del reloj o del cierre de Oficina.
    if new.estado = 'Terminada' and old.estado <> 'Terminada' then
      raise exception 'Para terminar una tarea usá "Marcar hecha" (queda registrado quién la cerró).';
    end if;
    if (new.inicio_real, new.fin_real) is distinct from (old.inicio_real, old.fin_real) then
      raise exception 'Las fechas reales salen del registro de tiempos.';
    end if;
  end if;

  if new.estado <> 'Bloqueada' then new.motivo_bloqueo := null; end if;
  if new.estado = 'Terminada' then new.avance := 100; end if;

  -- Responsable activo cuando se asigna o cambia.
  if new.responsable_id is not null and (tg_op = 'INSERT' or new.responsable_id is distinct from old.responsable_id)
     and not exists (select 1 from personas where id = new.responsable_id and activo) then
    raise exception 'No se pueden asignar tareas a una persona inactiva.';
  end if;
  if new.responsable_id is not null then new.responsable_texto := null; end if;

  -- Dependencias sin ciclos.
  ancestro := new.depende_de;
  while ancestro is not null loop
    if ancestro = new.id or vueltas > 1000 then
      raise exception 'La dependencia forma un ciclo.';
    end if;
    select depende_de into ancestro from tareas where id = ancestro;
    vueltas := vueltas + 1;
  end loop;
  return new;
end $$;
create trigger tareas_validar before insert or update on tareas for each row execute function validar_tarea();

create or replace function public.validar_ayudante() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from personas where id = new.persona_id and activo) then
    raise exception 'Elegí ayudantes activos registrados en Personal.';
  end if;
  if exists (select 1 from tareas where id = new.tarea_id and responsable_id = new.persona_id) then
    raise exception 'El responsable no puede ser también ayudante.';
  end if;
  return new;
end $$;
create trigger ayudantes_validar before insert or update on tarea_ayudantes for each row execute function validar_ayudante();

-- Reprogramar TO con motivo obligatorio. Si inicio y fin se corren lo mismo,
-- los días planificados se corren con ellos (como en saveTask).
create or replace function public.reprogramar_tarea(
  p_tarea uuid, p_version int,
  p_inicio date, p_inicio_hora time, p_fin date, p_fin_hora time,
  p_motivo text
) returns tareas
language plpgsql security definer set search_path = public as $$
declare
  t tareas;
  dias date[];
begin
  if not es_oficina() then raise exception 'Esta cuenta no tiene acceso a Oficina.'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Indicá el motivo de la reprogramación.'; end if;
  select * into t from tareas where id = p_tarea for update;
  if not found then raise exception 'La tarea ya no existe. Actualizá la lista.'; end if;
  if t.version <> p_version then
    raise exception 'La tarea cambió. Actualizá la lista antes de reprogramarla.' using errcode = '40001';
  end if;
  dias := case when t.programado_inicio is not null and t.programado_fin is not null
                and p_inicio - t.programado_inicio = p_fin - t.programado_fin
               then array(select d + (p_inicio - t.programado_inicio) from unnest(t.dias_planificados) d)
               else '{}' end;
  insert into reprogramaciones (tarea_id, antes, despues, motivo, por) values (
    p_tarea,
    jsonb_build_array(t.programado_inicio, t.programado_inicio_hora, t.programado_fin, t.programado_fin_hora),
    jsonb_build_array(p_inicio, p_inicio_hora, p_fin, p_fin_hora),
    trim(p_motivo), mi_persona_id());
  perform set_config('avex.reprogramando', 'si', true);
  update tareas set programado_inicio = p_inicio, programado_inicio_hora = p_inicio_hora,
                    programado_fin = p_fin, programado_fin_hora = p_fin_hora,
                    dias_planificados = dias
   where id = p_tarea returning * into t;
  perform set_config('avex.reprogramando', '', true);
  return t;
end $$;

-- ============================================================ Órdenes de trabajo
-- Número CC-AA-NNN: CC = código del cliente dueño de la aeronave, AA = año de apertura,
-- NNN = correlativo de OT, uno solo para todos los clientes, que vuelve a 000 después de 999.
-- El cliente se identifica por la matrícula: si la aeronave ya está registrada, su cliente
-- es el de la OT. Si es nueva, se registra con p_cliente_codigo (y p_cliente_nombre si el
-- cliente también es nuevo).
create or replace function public.crear_ot(
  p_solicitud uuid, p_matricula text, p_fecha_apertura date,
  p_descripcion text default '',
  p_cliente_codigo int default null, p_cliente_nombre text default null
) returns ordenes_trabajo
language plpgsql security definer set search_path = public as $$
declare
  ot ordenes_trabajo;
  cli clientes;
  nave aeronaves;
  mat text := upper(trim(coalesce(p_matricula, '')));
  sig int;
begin
  if not es_oficina() then raise exception 'Esta cuenta no tiene acceso a Oficina.'; end if;
  select * into ot from ordenes_trabajo where id = p_solicitud;
  if found then return ot; end if;   -- reintento de la misma solicitud
  if mat = '' then raise exception 'Completá la matrícula.'; end if;
  if p_fecha_apertura is null then raise exception 'Fecha de apertura inválida.'; end if;

  select * into nave from aeronaves where matricula = mat;
  if found then
    select * into cli from clientes where id = nave.cliente_id;
    if p_cliente_codigo is not null and p_cliente_codigo <> cli.codigo then
      raise exception '% pertenece al cliente % (%). Si cambió de dueño, actualizalo en Aeronaves.',
        mat, lpad(cli.codigo::text, 2, '0'), cli.nombre;
    end if;
  else
    if p_cliente_codigo is null then
      raise exception '% no está registrada. Indicá el código de cliente para darla de alta.', mat;
    end if;
    select * into cli from clientes where codigo = p_cliente_codigo;
    if not found then
      if coalesce(trim(p_cliente_nombre), '') = '' then
        raise exception 'El cliente % no existe. Indicá su nombre para darlo de alta.', lpad(p_cliente_codigo::text, 2, '0');
      end if;
      insert into clientes (codigo, nombre) values (p_cliente_codigo, trim(p_cliente_nombre)) returning * into cli;
    end if;
    insert into aeronaves (matricula, cliente_id) values (mat, cli.id) returning * into nave;
  end if;

  -- Un número a la vez, aunque dos personas creen OT juntas (bloquea la fila del contador).
  update contador_ot set ultimo = (ultimo + 1) % 1000 returning ultimo into sig;

  insert into ordenes_trabajo (id, tipo, numero, anio, correlativo, matricula, cliente_id,
                               fecha_apertura, descripcion, creado_por)
  values (p_solicitud, 'cliente',
          lpad(cli.codigo::text, 2, '0') || '-' || to_char(p_fecha_apertura, 'YY') || '-' || lpad(sig::text, 3, '0'),
          extract(year from p_fecha_apertura)::int % 100, sig, mat, cli.id,
          p_fecha_apertura, coalesce(p_descripcion, ''), mi_persona_id())
  returning * into ot;
  return ot;
exception when unique_violation then
  if sqlerrm like '%numero%' then
    raise exception 'El número % ya existe (el correlativo dio la vuelta en el mismo año). Revisá el contador de OT.',
      lpad(cli.codigo::text, 2, '0') || '-' || to_char(p_fecha_apertura, 'YY') || '-' || lpad(sig::text, 3, '0');
  end if;
  raise;
end $$;

-- El número de una OT ya creada no se cambia (las tareas y los papeles lo citan).
create or replace function public.proteger_numero_ot() returns trigger
language plpgsql as $$
begin
  if (new.numero, new.correlativo, new.anio) is distinct from (old.numero, old.correlativo, old.anio)
     and old.revisar is null then
    raise exception 'El número de una OT no se modifica.';
  end if;
  return new;
end $$;
create trigger ot_numero before update on ordenes_trabajo for each row execute function proteger_numero_ot();

-- ===================================================================== Reloj
-- QR de presencia de la TV: H001.P.<vence_ms>.<firma>. El secreto vive en
-- Supabase Vault con el nombre avex_qr_key (ver README).
create or replace function public.qr_firma(p_datos text) returns text
language plpgsql stable security definer set search_path = public as $$
declare k text;
begin
  select decrypted_secret into k from vault.decrypted_secrets where name = 'avex_qr_key';
  if coalesce(length(k), 0) < 32 then raise exception 'Falta configurar avex_qr_key en Vault.'; end if;
  return rtrim(translate(encode(hmac('AVEX-PRESENCIA-1:' || p_datos, k, 'sha256'), 'base64'), '+/', '-_'), '=');
end $$;
revoke execute on function public.qr_firma(text) from public, authenticated;

create or replace function public.qr_presencia() returns jsonb
language plpgsql security definer set search_path = public as $$
declare vence bigint := (extract(epoch from now()) * 1000)::bigint + 180000; datos text;
begin
  if not es_tv() then raise exception 'El QR de presencia sólo se muestra en la TV del hangar.'; end if;
  datos := 'H001.P.' || vence;
  return jsonb_build_object('codigo', datos || '.' || qr_firma(datos), 'vence_ms', vence, 'lugar', 'Hangar Ubrix');
end $$;

create or replace function public.validar_qr(p_codigo text) returns text
language plpgsql stable security definer set search_path = public as $$
declare partes text[] := string_to_array(coalesce(p_codigo, ''), '.'); vence bigint; ahora bigint;
begin
  if array_length(partes, 1) <> 4 or partes[1] <> 'H001' or partes[2] not in ('E', 'S', 'P') or partes[3] !~ '^\d{13}$'
     or qr_firma(array_to_string(partes[1:3], '.')) <> partes[4] then
    raise exception 'QR de Ubrix inválido.';
  end if;
  vence := partes[3]::bigint; ahora := (extract(epoch from now()) * 1000)::bigint;
  if vence < ahora or vence > ahora + 180000 then
    raise exception 'El QR venció. Escaneá el QR actual de la TV de Ubrix.';
  end if;
  return partes[1];
end $$;
revoke execute on function public.validar_qr(text) from public, authenticated;

-- Cierra el reloj de una persona en una tarea y guarda el intervalo.
create or replace function public.cerrar_reloj(p_persona uuid, p_tarea uuid, m movimientos) returns void
language plpgsql security definer set search_path = public as $$
declare r relojes_abiertos; ini movimientos;
begin
  delete from relojes_abiertos where persona_id = p_persona and tarea_id = p_tarea returning * into r;
  if r is null then return; end if;
  select * into ini from movimientos where id = r.desde_mov;
  insert into intervalos (persona_id, tipo, tarea_id, tarea_titulo, lugar, desde, hasta, mov_inicio, mov_fin)
  values (p_persona, 'TAREA', p_tarea, ini.tarea_titulo, ini.lugar, ini.en, greatest(m.en, ini.en), ini.id, m.id);
end $$;

-- Aplica un movimiento al estado. Es la única máquina de estados del reloj:
-- la usan fichar() en vivo y reconstruir_reloj() al corregir.
-- p_solo_persona: en reconstrucción, sólo se toca el estado de esa persona.
create or replace function public.aplicar_movimiento(m movimientos, p_solo_persona uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  st estado_reloj;
  r relojes_abiertos;
  mv movimientos;
  vivo boolean := p_solo_persona is null;
begin
  -- Terminar una tarea cierra los relojes abiertos de todos en esa tarea.
  if m.accion in ('TERMINAR', 'TERMINAR_OFICINA') then
    for r in select * from relojes_abiertos
              where tarea_id = m.tarea_id and (vivo or persona_id = p_solo_persona) loop
      perform cerrar_reloj(r.persona_id, r.tarea_id, m);
    end loop;
    if vivo and m.tarea_id is not null then
      perform set_config('avex.sistema', 'si', true);
      update tareas set estado = 'Terminada', avance = 100, fin_real = coalesce(fin_real, m.en)
       where id = m.tarea_id and estado <> 'Terminada';
      perform set_config('avex.sistema', '', true);
    end if;
    if m.accion = 'TERMINAR_OFICINA' or not (vivo or m.persona_id = p_solo_persona) then return; end if;
  end if;

  insert into estado_reloj (persona_id) values (m.persona_id) on conflict do nothing;
  select * into st from estado_reloj where persona_id = m.persona_id for update;

  if m.accion = 'ENTRADA' then
    update estado_reloj set presencia = 'dentro', lugar = m.lugar, entrada_mov = m.id where persona_id = m.persona_id;
  elsif m.accion = 'INICIAR' then
    insert into relojes_abiertos (persona_id, tarea_id, desde_mov) values (m.persona_id, m.tarea_id, m.id)
      on conflict do nothing;
    if vivo then
      perform set_config('avex.sistema', 'si', true);
      update tareas set estado = case when estado = 'Programada' then 'En curso'::estado_tarea else estado end,
                        inicio_real = coalesce(inicio_real, m.en)
       where id = m.tarea_id;
      perform set_config('avex.sistema', '', true);
    end if;
  elsif m.accion = 'DETENER' then
    perform cerrar_reloj(m.persona_id, m.tarea_id, m);
  elsif m.accion in ('BREAK', 'SALIDA') then
    for r in select * from relojes_abiertos where persona_id = m.persona_id loop
      perform cerrar_reloj(r.persona_id, r.tarea_id, m);
    end loop;
    if m.accion = 'BREAK' then
      update estado_reloj set presencia = 'break', break_mov = m.id where persona_id = m.persona_id;
    else
      if st.break_mov is not null then
        select * into mv from movimientos where id = st.break_mov;
        insert into intervalos (persona_id, tipo, lugar, desde, hasta, mov_inicio, mov_fin)
        values (m.persona_id, 'BREAK', mv.lugar, mv.en, m.en, mv.id, m.id);
      end if;
      if st.entrada_mov is not null then
        select * into mv from movimientos where id = st.entrada_mov;
        insert into intervalos (persona_id, tipo, lugar, desde, hasta, mov_inicio, mov_fin)
        values (m.persona_id, 'PRESENCIA', mv.lugar, mv.en, m.en, mv.id, m.id);
      end if;
      update estado_reloj set presencia = 'fuera', lugar = null, entrada_mov = null, break_mov = null
       where persona_id = m.persona_id;
    end if;
  elsif m.accion = 'VOLVER' then
    if st.break_mov is not null then
      select * into mv from movimientos where id = st.break_mov;
      insert into intervalos (persona_id, tipo, lugar, desde, hasta, mov_inicio, mov_fin)
      values (m.persona_id, 'BREAK', mv.lugar, mv.en, m.en, mv.id, m.id);
    end if;
    update estado_reloj set presencia = 'dentro', break_mov = null where persona_id = m.persona_id;
  end if;
  update estado_reloj set ultimo_mov = m.id where persona_id = m.persona_id;
end $$;
revoke execute on function public.aplicar_movimiento(movimientos, uuid) from public, authenticated;
revoke execute on function public.cerrar_reloj(uuid, uuid, movimientos) from public, authenticated;

-- Fichar desde el celular. p_ultimo_mov: el último movimiento que la pantalla
-- conocía (evita confirmar algo viejo si se fichó desde otra pantalla).
create or replace function public.fichar(
  p_accion text, p_solicitud uuid,
  p_tarea uuid default null, p_qr text default null,
  p_dependencia_aceptada boolean default false, p_ultimo_mov uuid default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  yo personas;
  st estado_reloj;
  t tareas;
  m movimientos;
  previo movimientos;
  lugar text;
  abiertas int;
  v_accion accion_reloj;
begin
  select * into yo from personas where id = mi_persona_id();
  if yo.id is null or not yo.puede_trabajo then raise exception 'Tu usuario no tiene habilitado Mi trabajo.'; end if;
  if p_accion not in ('ENTRADA', 'VOLVER', 'BREAK', 'SALIDA', 'INICIAR', 'DETENER', 'TERMINAR') then
    raise exception 'Acción inválida.';
  end if;
  v_accion := p_accion::accion_reloj;

  -- Bloqueo por persona: dos fichadas de la misma persona van en fila,
  -- las de personas distintas no se esperan entre sí.
  insert into estado_reloj (persona_id) values (yo.id) on conflict do nothing;
  select * into st from estado_reloj where persona_id = yo.id for update;

  select * into previo from movimientos where solicitud_id = p_solicitud;
  if found then
    if previo.persona_id <> yo.id or previo.accion <> v_accion or previo.tarea_id is distinct from p_tarea then
      raise exception 'Solicitud ya utilizada.';
    end if;
    return jsonb_build_object('guardado', true, 'repetido', true);
  end if;
  if p_ultimo_mov is distinct from st.ultimo_mov then
    raise exception 'Tu actividad cambió en otra pantalla. Actualizá antes de confirmar.';
  end if;

  if v_accion in ('ENTRADA', 'VOLVER', 'BREAK', 'SALIDA') then
    if p_tarea is not null then raise exception 'Acción de presencia inválida.'; end if;
    lugar := validar_qr(p_qr);
  else
    lugar := coalesce(st.lugar, 'H001');
    select * into t from tareas where id = p_tarea for update;
    if not found then raise exception 'La tarea no está disponible.'; end if;
  end if;

  if v_accion = 'ENTRADA' and st.presencia <> 'fuera' then raise exception 'Ya registraste tu entrada.'; end if;
  if v_accion = 'VOLVER'  and st.presencia <> 'break' then raise exception 'No estás en break.'; end if;
  if v_accion = 'BREAK'   and st.presencia <> 'dentro' then raise exception 'Primero registrá tu entrada.'; end if;
  if v_accion = 'SALIDA'  and st.presencia = 'fuera' then raise exception 'Ya registraste tu salida.'; end if;

  if v_accion = 'INICIAR' then
    if st.presencia <> 'dentro' then raise exception 'Primero registrá tu entrada o vuelta del break en la TV.'; end if;
    if exists (select 1 from relojes_abiertos where persona_id = yo.id and tarea_id = t.id) then
      raise exception 'Esa tarea ya tiene un reloj abierto.';
    end if;
    select count(*) into abiertas from relojes_abiertos where persona_id = yo.id;
    if abiertas >= 2 then raise exception 'Ya tenés dos tareas abiertas. Detené una antes de iniciar otra.'; end if;
    if t.estado = 'Terminada' then raise exception 'La tarea ya está terminada.'; end if;
    if t.estado = 'Bloqueada' then raise exception 'La tarea está bloqueada: %', t.motivo_bloqueo; end if;
    if t.depende_de is not null and not p_dependencia_aceptada then
      raise exception 'Confirmá el aviso de dependencia antes de iniciar.';
    end if;
  elsif v_accion = 'DETENER' then
    if not exists (select 1 from relojes_abiertos where persona_id = yo.id and tarea_id = t.id) then
      raise exception 'La tarea no tiene un reloj abierto.';
    end if;
  elsif v_accion = 'TERMINAR' then
    if t.responsable_id is distinct from yo.id then raise exception 'Solo el responsable puede terminar esta tarea.'; end if;
    if t.estado = 'Terminada' then raise exception 'La tarea ya está terminada.'; end if;
    if not exists (select 1 from movimientos where tarea_id = t.id and accion = 'INICIAR' and anulado_en is null) then
      raise exception 'Primero debe registrarse trabajo en la tarea.';
    end if;
  end if;

  insert into movimientos (persona_id, actor_email, accion, lugar, tarea_id, tarea_titulo, solicitud_id, dependencia_aceptada)
  values (yo.id, yo.email, v_accion, lugar, p_tarea, t.titulo, p_solicitud, coalesce(p_dependencia_aceptada, false))
  returning * into m;
  perform aplicar_movimiento(m);
  return jsonb_build_object('guardado', true, 'movimiento', m.id);
end $$;

-- "Marcar hecha" desde Oficina (antes: officeCompletion en saveTask).
create or replace function public.terminar_tarea_oficina(p_tarea uuid, p_version int, p_solicitud uuid) returns tareas
language plpgsql security definer set search_path = public as $$
declare t tareas; m movimientos;
begin
  if not es_oficina() then raise exception 'Esta cuenta no tiene acceso a Oficina.'; end if;
  select * into m from movimientos where solicitud_id = p_solicitud;
  if found then
    if m.accion <> 'TERMINAR_OFICINA' or m.tarea_id is distinct from p_tarea then raise exception 'Solicitud ya utilizada.'; end if;
    select * into t from tareas where id = p_tarea; return t;
  end if;
  select * into t from tareas where id = p_tarea for update;
  if not found then raise exception 'La tarea ya no existe. Actualizá la lista.'; end if;
  if t.estado = 'Terminada' then return t; end if;
  if t.version <> p_version then
    raise exception 'La tarea cambió. Actualizá la lista antes de marcarla hecha.' using errcode = '40001';
  end if;
  insert into movimientos (persona_id, actor_email, accion, tarea_id, tarea_titulo, solicitud_id)
  values (null, actor_email(), 'TERMINAR_OFICINA', t.id, t.titulo, p_solicitud) returning * into m;
  perform aplicar_movimiento(m);
  select * into t from tareas where id = p_tarea;
  return t;
end $$;

-- Rehace el estado y los intervalos de una persona desde sus movimientos válidos.
-- Es lo que permite corregir un error sin que se caiga Tiempos para todos.
create or replace function public.reconstruir_reloj(p_persona uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m movimientos;
begin
  perform 1 from estado_reloj where persona_id = p_persona for update;
  delete from intervalos where persona_id = p_persona;
  delete from relojes_abiertos where persona_id = p_persona;
  delete from estado_reloj where persona_id = p_persona;
  for m in select * from movimientos
            where anulado_en is null
              and (persona_id = p_persona or accion in ('TERMINAR', 'TERMINAR_OFICINA'))
            order by en, id loop
    perform aplicar_movimiento(m, p_persona);
  end loop;
end $$;
revoke execute on function public.reconstruir_reloj(uuid) from public, authenticated;

-- Anular una fichada equivocada (sólo administración). Queda registrada, no se borra.
-- Ojo: anular un TERMINAR no reabre la tarea; eso se hace aparte desde Oficina.
create or replace function public.anular_movimiento(p_movimiento uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare m movimientos;
begin
  if not es_admin() then raise exception 'Sólo administración puede anular fichadas.'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Indicá el motivo de la anulación.'; end if;
  update movimientos set anulado_en = now(), anulado_por = mi_persona_id(), motivo_anulacion = trim(p_motivo)
   where id = p_movimiento and anulado_en is null returning * into m;
  if not found then raise exception 'El movimiento no existe o ya estaba anulado.'; end if;
  if m.persona_id is not null then
    perform reconstruir_reloj(m.persona_id);
  else
    perform reconstruir_reloj(r.persona_id)
       from (select distinct persona_id from intervalos where mov_fin = m.id) r;
  end if;
end $$;

-- ===================================================================== Vistas
-- security_invoker: cada uno ve en la vista sólo lo que le permite RLS.

-- Reemplaza HorasDiarias: horas por día de Argentina, persona, tipo y tarea.
create or replace view public.horas_diarias with (security_invoker = true) as
select i.persona_id, p.nombre, d.dia::date as dia, i.tipo, i.tarea_id, i.tarea_titulo, o.numero as ot, o.matricula,
       round(sum(extract(epoch from
         least(i.hasta, (d.dia + interval '1 day') at time zone 'America/Argentina/Buenos_Aires')
         - greatest(i.desde, d.dia at time zone 'America/Argentina/Buenos_Aires'))) / 3600, 4) as horas
  from intervalos i
  join personas p on p.id = i.persona_id
  left join tareas t on t.id = i.tarea_id
  left join ordenes_trabajo o on o.id = t.ot_id
  cross join lateral generate_series(
    date_trunc('day', i.desde at time zone 'America/Argentina/Buenos_Aires'),
    date_trunc('day', i.hasta at time zone 'America/Argentina/Buenos_Aires'), interval '1 day') d(dia)
 group by 1, 2, 3, 4, 5, 6, 7, 8;

-- Reemplaza getActivity_: quién está, dónde y en qué tareas.
create or replace view public.actividad_actual with (security_invoker = true) as
select p.id as persona_id, p.nombre, coalesce(e.presencia, 'fuera') as presencia,
       case when e.lugar = 'H001' then 'Hangar Ubrix' else e.lugar end as lugar,
       coalesce((select jsonb_agg(jsonb_build_object('tarea_id', t.id, 'titulo', t.titulo, 'codigo', t.codigo,
                                                     'ot', o.numero, 'matricula', o.matricula, 'desde', mv.en))
                   from relojes_abiertos ra
                   join tareas t on t.id = ra.tarea_id
                   join movimientos mv on mv.id = ra.desde_mov
                   left join ordenes_trabajo o on o.id = t.ot_id
                  where ra.persona_id = p.id), '[]') as tareas_abiertas
  from personas p
  left join estado_reloj e on e.persona_id = p.id
 where p.activo;
