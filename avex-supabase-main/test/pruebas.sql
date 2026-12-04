-- Pruebas de reglas y permisos. Se corren con test/correr_pruebas.sh sobre una base local.
\set ON_ERROR_STOP 1
\set QUIET 1

create function public.esperar_error(p_sql text, p_fragmento text) returns void
language plpgsql as $$
begin
  execute p_sql;
  raise exception 'ESPERABA ERROR (%), pero se ejecutó: %', p_fragmento, p_sql;
exception when others then
  if sqlerrm like 'ESPERABA ERROR%' or position(lower(p_fragmento) in lower(sqlerrm)) = 0 then
    raise exception 'Error distinto. Esperaba "%", vino: %', p_fragmento, sqlerrm;
  end if;
end $$;
grant execute on function public.esperar_error(text, text) to authenticated;

-- Personal de prueba (como superusuario, igual que la importación).
insert into personas (id, nombre, email, es_admin, puede_oficina, puede_tv, puede_trabajo) values
  ('00000000-0000-0000-0000-00000000000a', 'Admin', 'admin@avex.test', true, true, true, false),
  ('00000000-0000-0000-0000-00000000000b', 'Oficina', 'oficina@avex.test', false, true, true, false),
  ('00000000-0000-0000-0000-00000000000c', 'Ana', 'ana@avex.test', false, false, false, true),
  ('00000000-0000-0000-0000-00000000000d', 'Beto', 'beto@avex.test', false, false, false, true);
insert into personas (nombre, email, activo) values ('Inactivo', 'inactivo@avex.test', false);
insert into legajos (persona_id, dni, cuil) values ('00000000-0000-0000-0000-00000000000c', '11222333', '20-11222333-4');

\echo '1. OT: número CC-AA-NNN, el cliente sale de la matrícula, el correlativo da la vuelta en 999'
set role authenticated; set request.jwt.claims = '{"email":"oficina@avex.test"}';
select esperar_error($$select crear_ot(gen_random_uuid(), 'LV-ABC', '2026-12-03')$$, 'no está registrada');
select esperar_error($$select crear_ot(gen_random_uuid(), 'LV-ABC', '2026-12-03', '', 7)$$, 'no existe');
select numero from crear_ot('10000000-0000-0000-0000-000000000001', 'lv-abc', '2026-12-03', 'Inspección', 1, 'Digital');
-- Misma aeronave: no hace falta el cliente, sale de la matrícula.
set request.jwt.claims = '{"email":"admin@avex.test"}';
update contador_ot set ultimo = 998;
set request.jwt.claims = '{"email":"oficina@avex.test"}';
update contador_ot set ultimo = 5;  -- Oficina no puede: no cambia nada
do $$ begin assert (select ultimo from contador_ot) = 998, 'Oficina cambió el contador'; end $$;
select numero from crear_ot('10000000-0000-0000-0000-000000000002', 'LV-ABC', '2026-12-04');
select numero from crear_ot('10000000-0000-0000-0000-000000000003', 'LV-XYZ', '2027-01-05', '', 5, 'Otro cliente');
do $$ begin
  assert (select array_agg(numero order by creado_en, numero) from ordenes_trabajo)
       = array['01-26-001', '01-26-999', '05-27-000'], 'numeración incorrecta: ' || (select string_agg(numero, ',') from ordenes_trabajo);
  -- Reintento con la misma solicitud: devuelve la misma OT, no crea otra.
  assert (select numero from crear_ot('10000000-0000-0000-0000-000000000001', 'LV-ABC', '2026-12-03')) = '01-26-001';
  assert (select count(*) from ordenes_trabajo) = 3;
  assert (select codigo from clientes c join aeronaves a on a.cliente_id = c.id where a.matricula = 'LV-ABC') = 1;
end $$;
select esperar_error($$select crear_ot(gen_random_uuid(), 'LV-ABC', current_date, '', 5)$$, 'pertenece al cliente 01');
select esperar_error($$update ordenes_trabajo set numero = '01-26-555' where correlativo = 1$$, 'no se modifica');
-- La vuelta choca con un número del mismo año: avisa y no consume el correlativo.
set request.jwt.claims = '{"email":"admin@avex.test"}';
update contador_ot set ultimo = 0;
set request.jwt.claims = '{"email":"oficina@avex.test"}';
select esperar_error($$select crear_ot(gen_random_uuid(), 'LV-ABC', '2026-12-05')$$, 'ya existe');
do $$ begin assert (select ultimo from contador_ot) = 0, 'el contador no debe avanzar si falla'; end $$;

\echo '2. Tareas: alta, permisos de Oficina y operarios'
insert into tareas (id, ot_id, titulo, responsable_id, presupuesto_inicio, presupuesto_fin)
values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Cambiar batería',
        '00000000-0000-0000-0000-00000000000c', '2026-12-03', '2026-12-04'),
       ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Revisar tren',
        '00000000-0000-0000-0000-00000000000d', '2026-12-03', '2026-12-03');
do $$ begin
  assert (select programado_inicio from tareas where id = '20000000-0000-0000-0000-000000000001') = '2026-12-03', 'TO = RT al crear';
end $$;
select esperar_error($$insert into tareas (titulo, responsable_id, presupuesto_inicio, presupuesto_fin)
  values ('x', (select id from personas where email = 'inactivo@avex.test'), current_date, current_date)$$, 'inactiva');
select esperar_error($$insert into tareas (titulo, responsable_id, presupuesto_inicio, presupuesto_fin)
  values ('x', '00000000-0000-0000-0000-00000000000c', '2026-12-05', '2026-12-01')$$, 'check');
update tareas set depende_de = '20000000-0000-0000-0000-000000000002', version = 1 where id = '20000000-0000-0000-0000-000000000001';
select esperar_error($$update tareas set depende_de = '20000000-0000-0000-0000-000000000001', version = 1
  where id = '20000000-0000-0000-0000-000000000002'$$, 'ciclo');

set request.jwt.claims = '{"email":"ana@avex.test"}';
do $$ begin
  assert (select count(*) from tareas) = 1, 'Ana ve sólo su tarea';
  assert (select count(*) from legajos) = 0, 'Ana no ve legajos';
end $$;
select esperar_error($$insert into tareas (titulo, responsable_id, presupuesto_inicio, presupuesto_fin)
  values ('x', '00000000-0000-0000-0000-00000000000c', current_date, current_date)$$, 'row-level security');
-- Un operario no puede cambiar una tarea (el UPDATE no afecta filas).
update tareas set titulo = 'hackeado';
do $$ begin assert (select titulo from tareas) = 'Cambiar batería'; end $$;

\echo '3. Versión: no se pisa un cambio ajeno'
set request.jwt.claims = '{"email":"oficina@avex.test"}';
update tareas set avance = 10, version = 1 where id = '20000000-0000-0000-0000-000000000002';
select esperar_error($$update tareas set avance = 20, version = 1 where id = '20000000-0000-0000-0000-000000000002'$$, 'cambió mientras');

\echo '4. Reprogramar exige motivo y corre los días planificados'
select esperar_error($$update tareas set programado_fin = '2026-12-10', version = 2
  where id = '20000000-0000-0000-0000-000000000002'$$, 'Reprogramar');
select esperar_error($$select reprogramar_tarea('20000000-0000-0000-0000-000000000002', 2,
  '2026-12-04', '08:00', '2026-12-04', '17:00', '  ')$$, 'motivo');
select esperar_error($$update tareas set presupuesto_fin = '2026-12-09', version = 2
  where id = '20000000-0000-0000-0000-000000000002'$$, 'RT no se modifican');
reset role;
select set_config('avex.reprogramando', 'si', false) \g /dev/null
update tareas set dias_planificados = '{2026-12-03}' where id = '20000000-0000-0000-0000-000000000002' and version = 2;
select set_config('avex.reprogramando', '', false) \g /dev/null
set role authenticated;
select programado_inicio, dias_planificados from reprogramar_tarea('20000000-0000-0000-0000-000000000002', 3,
  '2026-12-05', '00:00', '2026-12-05', '00:00', 'Falta repuesto');
do $$ begin
  assert (select dias_planificados from tareas where id = '20000000-0000-0000-0000-000000000002') = '{2026-12-05}';
  assert (select count(*) from reprogramaciones) = 1;
end $$;

\echo '5. Bloqueada: exige motivo y no se puede iniciar'
select esperar_error($$update tareas set estado = 'Bloqueada', version = 4 where id = '20000000-0000-0000-0000-000000000002'$$, 'check');
update tareas set estado = 'Bloqueada', motivo_bloqueo = 'Esperando repuesto', version = 4 where id = '20000000-0000-0000-0000-000000000002';
select esperar_error($$update tareas set estado = 'Terminada', version = 5 where id = '20000000-0000-0000-0000-000000000002'$$, 'Marcar hecha');

\echo '6. Reloj: entrada, iniciar, break, terminar'
set request.jwt.claims = '{"email":"admin@avex.test"}';
select qr_presencia() ->> 'codigo' as qr \gset
set request.jwt.claims = '{"email":"ana@avex.test"}';
select esperar_error($$select fichar('INICIAR', gen_random_uuid(), '20000000-0000-0000-0000-000000000001')$$, 'entrada');
select esperar_error($$select fichar('ENTRADA', gen_random_uuid(), null, 'H001.P.9999999999999.firmafalsa')$$, 'inválido');
select fichar('ENTRADA', '30000000-0000-0000-0000-000000000001', null, :'qr');
-- Reintento idéntico: no duplica.
select fichar('ENTRADA', '30000000-0000-0000-0000-000000000001', null, :'qr');
select ultimo_mov as ult from estado_reloj \gset
select esperar_error($$select fichar('INICIAR', gen_random_uuid(), '20000000-0000-0000-0000-000000000001', null, false, '$$ || :'ult' || $$')$$, 'dependencia');
select fichar('INICIAR', '30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', null, true, :'ult');
select esperar_error($$select fichar('BREAK', gen_random_uuid(), null, '$$ || :'qr' || $$', false, '$$ || :'ult' || $$')$$, 'otra pantalla');
select ultimo_mov as ult from estado_reloj \gset
select fichar('BREAK', '30000000-0000-0000-0000-000000000003', null, :'qr', false, :'ult');
select ultimo_mov as ult from estado_reloj \gset
select fichar('VOLVER', '30000000-0000-0000-0000-000000000004', null, :'qr', false, :'ult');
select ultimo_mov as ult from estado_reloj \gset
select fichar('INICIAR', '30000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-000000000001', null, true, :'ult');
select ultimo_mov as ult from estado_reloj \gset
select esperar_error($$select fichar('INICIAR', gen_random_uuid(), '20000000-0000-0000-0000-000000000002', null, true, '$$ || :'ult' || $$')$$, 'bloqueada');
select fichar('TERMINAR', '30000000-0000-0000-0000-000000000006', '20000000-0000-0000-0000-000000000001', null, false, :'ult');
do $$ begin
  assert (select count(*) from movimientos) = 6, 'movimientos';
  assert (select count(*) from relojes_abiertos) = 0, 'relojes cerrados';
  assert (select count(*) from intervalos where tipo = 'TAREA') = 2, 'dos tramos de tarea';
  assert (select count(*) from intervalos where tipo = 'BREAK') = 1, 'un break';
end $$;
reset role;
do $$ begin
  assert (select estado::text || '/' || avance from tareas where id = '20000000-0000-0000-0000-000000000001') = 'Terminada/100';
  assert (select fin_real is not null and inicio_real is not null from tareas where id = '20000000-0000-0000-0000-000000000001');
end $$;
set role authenticated;
select ultimo_mov as ult from estado_reloj where persona_id = '00000000-0000-0000-0000-00000000000c' \gset
select fichar('SALIDA', '30000000-0000-0000-0000-000000000007', null, :'qr', false, :'ult');

\echo '7. Oficina ve todo; Beto no ve lo de Ana'
set request.jwt.claims = '{"email":"beto@avex.test"}';
do $$ begin
  assert (select count(*) from movimientos) = 0;
  assert (select count(*) from intervalos) = 0;
end $$;
set request.jwt.claims = '{"email":"oficina@avex.test"}';
do $$ begin
  assert (select count(*) from movimientos) = 7;
  assert (select count(*) from actividad_actual) = 4;
  assert (select presencia from actividad_actual where nombre = 'Ana') = 'fuera';
  assert (select count(*) from horas_diarias where nombre = 'Ana') >= 3;
  assert (select count(*) from legajos) = 0, 'Oficina no ve legajos';
end $$;

\echo '8. Anular una fichada rehace el reloj de esa persona'
select esperar_error($$select anular_movimiento('30000000-0000-0000-0000-000000000001', 'x')$$, 'administración');
set request.jwt.claims = '{"email":"admin@avex.test"}';
select anular_movimiento(id, 'Break marcado por error') from movimientos where solicitud_id = '30000000-0000-0000-0000-000000000003';
do $$ begin
  assert (select count(*) from intervalos where tipo = 'BREAK') = 0, 'sin break';
  assert (select count(*) from intervalos where tipo = 'TAREA') = 1, 'un solo tramo de tarea al anular el break';
  assert (select presencia from estado_reloj where persona_id = '00000000-0000-0000-0000-00000000000c') = 'fuera';
end $$;

\echo '9. Legajos: sólo admin, y la auditoría no guarda los valores'
update legajos set dni = '99888777', version = 1 where persona_id = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  assert (select count(*) from legajos) = 1;
  assert not exists (select 1 from auditoria where tabla = 'legajos' and cambios::text like '%99888777%'), 'DNI en auditoría';
  assert exists (select 1 from auditoria where tabla = 'legajos' and cambios ? 'dni');
end $$;

\echo '10. Marcar hecha desde Oficina y al menos un admin'
set request.jwt.claims = '{"email":"oficina@avex.test"}';
update tareas set estado = 'Programada', version = 5 where id = '20000000-0000-0000-0000-000000000002';
select estado from terminar_tarea_oficina('20000000-0000-0000-0000-000000000002', 6, '30000000-0000-0000-0000-000000000099');
set request.jwt.claims = '{"email":"admin@avex.test"}';
select esperar_error($$update personas set es_admin = false, version = 1 where email = 'admin@avex.test'$$, 'administradora');

\echo '11. Perfil y tarea por QR'
set role authenticated; set request.jwt.claims = '{"email":"beto@avex.test"}';
do $$ begin
  assert (mi_perfil() ->> 'nombre') = 'Beto' and (mi_perfil() ->> 'oficina')::boolean = false;
  -- Beto no ve la tarea de Ana en la lista, pero sí puede abrirla desde su QR para colaborar.
  assert (select count(*) from tareas where id = '20000000-0000-0000-0000-000000000001') = 0;
  assert (tarea_para_fichar('20000000-0000-0000-0000-000000000001') ->> 'titulo') = 'Cambiar batería';
end $$;
set request.jwt.claims = '{"email":"oficina@avex.test"}';
do $$ begin
  assert tarea_para_fichar('20000000-0000-0000-0000-000000000001') is null, 'sin Mi trabajo no hay datos';
  assert (mi_perfil() ->> 'oficina')::boolean;
end $$;
set request.jwt.claims = '{"email":"nadie@otro.com"}';
do $$ begin assert mi_perfil() is null; end $$;
reset role;

\echo '13. OT completa: MH del RT, inspección y materiales'
reset role;
insert into personas (id, nombre, email, es_rt, es_inspector, puede_compras, puede_trabajo) values
  ('00000000-0000-0000-0000-0000000000e1', 'RT', 'rt@avex.test', true, false, false, false),
  ('00000000-0000-0000-0000-0000000000e2', 'Maxi', 'insp@avex.test', false, true, false, false),
  ('00000000-0000-0000-0000-0000000000e3', 'Victoriano', 'compras@avex.test', false, false, true, false);
set role authenticated;
-- Oficina carga su estimación pero no la del RT.
set request.jwt.claims = '{"email":"oficina@avex.test"}';
insert into tareas (id, titulo, responsable_id, presupuesto_inicio, presupuesto_fin)
values ('20000000-0000-0000-0000-000000000003', 'Pendiente', '00000000-0000-0000-0000-00000000000c', '2026-12-10', '2026-12-11');
select esperar_error($$insert into tareas (titulo, responsable_id, presupuesto_inicio, presupuesto_fin, mh_rt) values ('x', '00000000-0000-0000-0000-00000000000c', '2026-12-10', '2026-12-11', 4)$$, 'RT');
update tareas set mh_oficina = 3.5, version = (select version from tareas where id = '20000000-0000-0000-0000-000000000001')
 where id = '20000000-0000-0000-0000-000000000001';
select esperar_error($$update tareas set mh_rt = 2, version = (select version from tareas where id = '20000000-0000-0000-0000-000000000001') where id = '20000000-0000-0000-0000-000000000001'$$, 'RT');
select esperar_error($$select inspeccionar_tarea('20000000-0000-0000-0000-000000000002', 1)$$, 'inspector');
-- El RT ve todas las tareas y carga sus horas.
set request.jwt.claims = '{"email":"rt@avex.test"}';
update tareas set mh_rt = 2, version = (select version from tareas where id = '20000000-0000-0000-0000-000000000001')
 where id = '20000000-0000-0000-0000-000000000001';
do $$ begin assert (select mh_rt from tareas where id = '20000000-0000-0000-0000-000000000001') = 2, 'el RT no pudo cargar MH'; end $$;
select esperar_error($$update tareas set inspeccionado_en = now(), inspeccionado_por = '00000000-0000-0000-0000-0000000000e1', version = (select version from tareas where id = '20000000-0000-0000-0000-000000000002') where id = '20000000-0000-0000-0000-000000000002'$$, 'Inspeccionar');
-- El inspector firma sólo tareas terminadas.
set request.jwt.claims = '{"email":"insp@avex.test"}';
select esperar_error($$select inspeccionar_tarea('20000000-0000-0000-0000-000000000003', 1)$$, 'terminadas');
select inspeccionar_tarea('20000000-0000-0000-0000-000000000002', (select version from tareas where id = '20000000-0000-0000-0000-000000000002'), 'Conforme');
do $$ begin
  assert (select inspeccionado_por from tareas where id = '20000000-0000-0000-0000-000000000002') = '00000000-0000-0000-0000-0000000000e2';
end $$;
-- Un mecánico pide un consumible para su tarea; no puede marcarlo comprado. Compras sí.
set request.jwt.claims = '{"email":"ana@avex.test"}';
insert into materiales (tarea_id, clase, descripcion, cantidad) values ('20000000-0000-0000-0000-000000000001', 'Consumible', 'Sellador', 1);
select esperar_error($$insert into materiales (tarea_id, descripcion, estado) values ('20000000-0000-0000-0000-000000000001', 'Filtro', 'Recibido')$$, 'row-level security');
update materiales set estado = 'Pedido', version = 1;  -- sin permiso: no cambia nada
do $$ begin assert (select estado from materiales) = 'A pedir'; end $$;
set request.jwt.claims = '{"email":"compras@avex.test"}';
update materiales set estado = 'Pedido', proveedor = 'Aeroparts', version = 1;
do $$ begin
  assert (select estado from materiales) = 'Pedido';
  assert (select ot_id from materiales) is not distinct from (select ot_id from tareas where id = '20000000-0000-0000-0000-000000000001');
  assert (select solicitado_por from materiales) = '00000000-0000-0000-0000-00000000000c';
  assert (mi_perfil() ->> 'compras')::boolean and not (mi_perfil() ->> 'oficina')::boolean;
end $$;
reset role;

\echo '14. Stock: entradas, salidas por lote, sin negativos, material entregado y trazabilidad'
reset role; set role authenticated;
set request.jwt.claims = '{"email":"ana@avex.test"}';
select esperar_error($$insert into articulos (descripcion) values ('Trapo')$$, 'row-level security');
set request.jwt.claims = '{"email":"compras@avex.test"}';
insert into articulos (id, clase, part_number, descripcion, unidad, stock_minimo)
values ('30000000-0000-0000-0000-000000000001', 'Consumible', 'PR-1422', 'Sellador', 'cart', 2);
select esperar_error($$insert into articulos (part_number, descripcion) values ('pr-1422', ' sellador')$$, 'articulos_unico');
insert into movimientos_stock (articulo_id, tipo, cantidad, lote, vencimiento, origen)
values ('30000000-0000-0000-0000-000000000001', 'Entrada', 3, 'L1', '2027-03-01', 'Aeroparts'),
       ('30000000-0000-0000-0000-000000000001', 'Entrada', 2, 'L2', '2027-09-01', 'Aeroparts');
select esperar_error($$insert into movimientos_stock (articulo_id, tipo, cantidad, lote) values ('30000000-0000-0000-0000-000000000001', 'Salida', 4, 'L1')$$, 'No alcanza');
select esperar_error($$insert into movimientos_stock (articulo_id, tipo, cantidad, lote) values ('30000000-0000-0000-0000-000000000001', 'Salida', 6, 'L2')$$, 'No alcanza');
select esperar_error($$insert into movimientos_stock (articulo_id, tipo, cantidad, lote) values ('30000000-0000-0000-0000-000000000001', 'Ajuste', -1, 'L1')$$, 'check');
-- Salida para el material que pidió Ana: queda Entregado, con su OT.
insert into movimientos_stock (articulo_id, tipo, cantidad, lote, material_id)
select '30000000-0000-0000-0000-000000000001', 'Salida', 3, 'L1', id from materiales where descripcion = 'Sellador';
do $$ begin
  assert (select estado from materiales where descripcion = 'Sellador') = 'Entregado';
  assert (select origen from materiales where descripcion = 'Sellador') = 'Stock';
  assert (select recibido_por from materiales where descripcion = 'Sellador') = '00000000-0000-0000-0000-0000000000e3';
  assert (select ot_id from movimientos_stock where tipo = 'Salida') is not distinct from (select ot_id from materiales where descripcion = 'Sellador');
  assert (select existencia from stock_actual where id = '30000000-0000-0000-0000-000000000001') = 2;
  assert (select bajo_minimo from stock_actual where id = '30000000-0000-0000-0000-000000000001');
  assert (select proximo_vencimiento from stock_actual where id = '30000000-0000-0000-0000-000000000001') = '2027-09-01', 'L1 se agotó: vence primero L2';
  assert (select count(*) from stock_lotes) = 1;
end $$;
-- Los movimientos no se editan ni se borran.
select esperar_error($$update movimientos_stock set cantidad = 99$$, 'permission denied');
select esperar_error($$delete from movimientos_stock$$, 'permission denied');
-- Si hay lotes, la salida tiene que decir de cuál.
select esperar_error($$insert into movimientos_stock (articulo_id, tipo, cantidad) values ('30000000-0000-0000-0000-000000000001', 'Salida', 1)$$, 'lote');
-- Repuesto que trae el cliente: al recibirlo queda quién y cuándo.
insert into materiales (tarea_id, descripcion, part_number, origen) values ('20000000-0000-0000-0000-000000000001', 'Filtro de aceite', 'CH48108', 'Cliente');
update materiales set estado = 'Recibido', numero_serie = 'SN123', certificado = '8130-3 N° 55', version = 1 where descripcion = 'Filtro de aceite';
do $$ begin assert (select recibido_por is not null and recibido_en is not null from materiales where descripcion = 'Filtro de aceite'); end $$;
reset role;

\echo '12. Sin login no se ve nada'
reset role; set role anon;
select esperar_error($$select count(*) from tareas$$, 'permission denied');
reset role;
\echo 'TODAS LAS PRUEBAS PASARON'
