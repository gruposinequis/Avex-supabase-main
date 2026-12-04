-- AVEX · Ajustes para proyectos nuevos de Supabase.
--
-- 1) Las tablas nuevas ya no quedan habilitadas solas para los usuarios con login
--    ("permission denied for table ..."). Se habilitan acá; lo que cada uno ve o
--    cambia lo siguen decidiendo las políticas RLS de 002.
-- 2) pgcrypto está en el esquema "extensions", que las funciones no veían
--    ("function hmac(...) does not exist").

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

grant execute on function
  public.mi_persona_id(), public.es_admin(), public.es_oficina(), public.es_tv(), public.puede_ver_tarea(uuid),
  public.actor_email(), public.mi_perfil(), public.tarea_para_fichar(uuid),
  public.fichar(text, uuid, uuid, text, boolean, uuid),
  public.terminar_tarea_oficina(uuid, int, uuid),
  public.reprogramar_tarea(uuid, int, date, time, date, time, text),
  public.crear_ot(uuid, text, date, text, int, text),
  public.qr_presencia(), public.anular_movimiento(uuid, text)
to authenticated;

alter function public.qr_firma(text) set search_path = public, extensions;
