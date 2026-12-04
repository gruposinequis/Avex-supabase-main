-- AVEX: cerrar acceso anonimo e interno antes de habilitar usuarios.
-- Revocar PUBLIC tambien: quitar anon solo no elimina permisos heredados.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as firma
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke execute on function %s from public, anon', f.firma);
    execute format('alter function %s set search_path = public, extensions', f.firma);
  end loop;
end $$;
revoke execute on function public.auditar() from authenticated;
revoke execute on function public.qr_firma(text), public.validar_qr(text),
 public.aplicar_movimiento(public.movimientos, uuid),
 public.cerrar_reloj(uuid, uuid, public.movimientos),
 public.reconstruir_reloj(uuid) from authenticated;
