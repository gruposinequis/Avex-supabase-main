-- AVEX · Esquema base
-- Reemplaza las hojas: Usuarios, Accesos, OrdenesTrabajo, Tareas AVEX, Movimientos.
-- La base controla lo que antes validaba el código a mano (claves foráneas,
-- únicos, estados permitidos, fechas coherentes).

create extension if not exists citext;
create extension if not exists pgcrypto;


create type estado_tarea as enum ('Programada', 'En curso', 'Bloqueada', 'Terminada');
create type accion_reloj as enum ('ENTRADA', 'BREAK', 'VOLVER', 'SALIDA', 'INICIAR', 'DETENER', 'TERMINAR', 'TERMINAR_OFICINA');
create type presencia as enum ('fuera', 'dentro', 'break');
create type tipo_intervalo as enum ('PRESENCIA', 'BREAK', 'TAREA');

-- ---------------------------------------------------------------- Personal
-- Permisos en la misma fila: reemplaza la hoja Accesos y OFFICE_EMAILS/TV_EMAILS.
create table personas (
  id            uuid primary key default gen_random_uuid(),
  nombre        text not null check (length(trim(nombre)) between 1 and 100),
  email         citext not null unique check (email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  activo        boolean not null default true,
  puede_oficina boolean not null default false,
  puede_tv      boolean not null default false,
  puede_trabajo boolean not null default true,
  es_admin      boolean not null default false,
  version       integer not null default 1,
  creado_en     timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

-- Datos sensibles separados: sólo administración los ve (ver seguridad).
create table legajos (
  persona_id   uuid primary key references personas(id) on delete cascade,
  dni          text check (length(dni) <= 80),
  cuil         text check (length(cuil) <= 80),
  domicilio    text check (length(domicilio) <= 500),
  telefono     text check (length(telefono) <= 80),
  cma_vence    date,
  licencias    text[] not null default '{}' check (licencias <@ array['A','B','C']),
  version      integer not null default 1,
  actualizado_en timestamptz not null default now()
);

create table legajo_documentos (
  id           uuid primary key default gen_random_uuid(),
  persona_id   uuid not null references personas(id) on delete cascade,
  categoria    text not null check (categoria in ('foto', 'CMA', 'licencia', 'curso', 'DNI')),
  titulo       text not null check (length(titulo) <= 180),
  nombre_archivo text not null check (length(nombre_archivo) <= 180),
  ruta_storage text not null unique,          -- bucket "legajos": <persona_id>/<archivo>
  mime         text not null check (mime in ('application/pdf', 'image/png', 'image/jpeg')),
  subido_en    timestamptz not null default now(),
  subido_por   uuid references personas(id)
);

-- --------------------------------------------------------- Órdenes de trabajo
-- Código de cliente: los 2 primeros dígitos del número de OT.
create table clientes (
  id      uuid primary key default gen_random_uuid(),
  codigo  integer not null unique check (codigo between 1 and 99),
  nombre  text not null unique check (length(trim(nombre)) between 1 and 120)
);

-- El cliente se identifica por la matrícula de su aeronave.
create table aeronaves (
  matricula  text primary key check (matricula = upper(trim(matricula)) and length(matricula) between 1 and 32),
  cliente_id uuid not null references clientes(id),
  modelo     text check (length(modelo) <= 120),
  creado_en  timestamptz not null default now()
);
create index on aeronaves (cliente_id);

-- Número: CC-AA-NNN. CC = código de cliente, AA = año de apertura,
-- NNN = correlativo de OT (vuelve a 000 después de 999).
-- Las OT internas (TALLER, PAÑOL) no llevan número de cliente ni matrícula.
create table ordenes_trabajo (
  id            uuid primary key default gen_random_uuid(),
  tipo          text not null default 'cliente' check (tipo in ('cliente', 'interna')),
  numero        text not null unique,
  anio          smallint check (anio between 0 and 99),
  correlativo   integer check (correlativo between 0 and 999),
  matricula     text references aeronaves(matricula) on update cascade,
  cliente_id    uuid references clientes(id),       -- dueño de la aeronave al abrir la OT
  fecha_apertura date,
  descripcion   text check (length(descripcion) <= 3000),
  estado        text not null default 'Abierta' check (estado in ('Abierta', 'Cerrada')),
  -- Importadas con datos dudosos (número repetido o mal escrito): Oficina las revisa.
  revisar       text,
  creado_en     timestamptz not null default now(),
  creado_por    uuid references personas(id),
  check (tipo = 'interna' or revisar is not null or
         (numero ~ '^\d{2}-\d{2}-\d{3}$' and anio is not null and correlativo is not null
          and matricula is not null and cliente_id is not null)),
  check (tipo = 'cliente' or (matricula is null and cliente_id is null and correlativo is null))
);
create index on ordenes_trabajo (matricula);

-- Último correlativo de OT usado (una sola fila). Administración puede ajustarlo
-- si se numeró alguna OT fuera del sistema.
create table contador_ot (
  unica   boolean primary key default true check (unica),
  ultimo  integer not null default 0 check (ultimo between 0 and 999)
);
insert into contador_ot default values;

-- ------------------------------------------------------------------ Tareas
-- "programado_*" es TO (lo que se reprograma); "presupuesto_*" es RT (la línea base).
create table tareas (
  id               uuid primary key default gen_random_uuid(),
  legacy_id        text unique,               -- avex-legacy-N u otro id de la planilla
  legacy_numero    text,
  ot_id            uuid references ordenes_trabajo(id),
  codigo           text check (length(codigo) <= 64),
  titulo           text not null check (length(trim(titulo)) between 1 and 180),
  descripcion      text not null default '' check (length(descripcion) <= 3000),
  responsable_id   uuid references personas(id),
  responsable_texto text,                     -- sólo tareas viejas sin persona registrada
  estado           estado_tarea not null default 'Programada',
  motivo_bloqueo   text check (length(motivo_bloqueo) <= 500),
  avance           smallint not null default 0 check (avance between 0 and 100),
  depende_de       uuid references tareas(id) on delete restrict,
  terceros         boolean not null default false,
  requiere_materiales boolean not null default false,
  programado_inicio date,
  programado_inicio_hora time not null default '00:00',
  programado_fin    date,
  programado_fin_hora time not null default '00:00',
  presupuesto_inicio date,
  presupuesto_inicio_hora time not null default '00:00',
  presupuesto_fin    date,
  presupuesto_fin_hora time not null default '00:00',
  dias_planificados date[] not null default '{}',
  inicio_real      timestamptz,
  fin_real         timestamptz,
  pdf_ruta         text,                      -- bucket "tareas": <tarea_id>/<archivo>
  pdf_nombre       text,
  pdf_drive_id_viejo text,                    -- id de Drive, hasta mover el archivo a Storage
  version          integer not null default 1,
  creado_en        timestamptz not null default now(),
  actualizado_en   timestamptz not null default now(),
  check (depende_de is distinct from id),
  check (estado <> 'Bloqueada' or motivo_bloqueo is not null),
  check (estado <> 'Terminada' or avance = 100),
  check (programado_fin is null or programado_inicio is null or
         (programado_fin, programado_fin_hora) >= (programado_inicio, programado_inicio_hora)),
  check (presupuesto_fin is null or presupuesto_inicio is null or
         (presupuesto_fin, presupuesto_fin_hora) >= (presupuesto_inicio, presupuesto_inicio_hora)),
  check (fin_real is null or inicio_real is null or fin_real >= inicio_real)
);
create index on tareas (ot_id);
create index on tareas (responsable_id);
create index on tareas (depende_de);
create index on tareas (estado) where estado <> 'Terminada';

-- Reemplaza la lista "id1,id2" de helperUserIds.
create table tarea_ayudantes (
  tarea_id   uuid not null references tareas(id) on delete cascade,
  persona_id uuid not null references personas(id),
  primary key (tarea_id, persona_id)
);
create index on tarea_ayudantes (persona_id);

-- Toda reprogramación TO exige motivo (antes iba dentro del texto de Auditoría).
create table reprogramaciones (
  id        bigint generated always as identity primary key,
  tarea_id  uuid not null references tareas(id) on delete cascade,
  antes     jsonb not null,
  despues   jsonb not null,
  motivo    text not null check (length(trim(motivo)) between 1 and 1000),
  por       uuid references personas(id),
  en        timestamptz not null default now()
);

-- ------------------------------------------------------------------ Tiempos
-- Registro original: sólo se agrega. Un error se corrige anulando, nunca borrando.
create table movimientos (
  id           uuid primary key default gen_random_uuid(),
  en           timestamptz not null default now(),
  persona_id   uuid references personas(id),   -- null: cierre hecho por Oficina
  actor_email  citext not null,
  accion       accion_reloj not null,
  lugar        text,
  tarea_id     uuid references tareas(id) on delete set null,
  tarea_titulo text,                                 -- copia para el historial
  solicitud_id uuid not null unique,                 -- idempotencia: un reintento no duplica
  dependencia_aceptada boolean not null default false,
  anulado_en   timestamptz,
  anulado_por  uuid references personas(id),
  motivo_anulacion text,
  check ((anulado_en is null) = (motivo_anulacion is null)),
  check (accion = 'TERMINAR_OFICINA' or persona_id is not null),
  check (accion not in ('INICIAR', 'DETENER', 'TERMINAR', 'TERMINAR_OFICINA') or tarea_titulo is not null)
);
create index on movimientos (persona_id, en);
create index on movimientos (tarea_id);

-- Estado actual de cada persona: se actualiza en la misma operación que el
-- movimiento, así fichar no recorre todo el historial.
create table estado_reloj (
  persona_id uuid primary key references personas(id),
  presencia  presencia not null default 'fuera',
  lugar      text,
  entrada_mov uuid references movimientos(id),
  break_mov   uuid references movimientos(id),
  ultimo_mov  uuid references movimientos(id)
);

create table relojes_abiertos (
  persona_id uuid not null references personas(id),
  tarea_id   uuid not null references tareas(id) on delete cascade,
  desde_mov  uuid not null references movimientos(id),
  primary key (persona_id, tarea_id)
);

-- Intervalos cerrados: base de HorasDetalle / HorasDiarias. Regenerables desde movimientos.
create table intervalos (
  id         bigint generated always as identity primary key,
  persona_id uuid not null references personas(id),
  tipo       tipo_intervalo not null,
  tarea_id   uuid references tareas(id) on delete set null,
  tarea_titulo text,
  lugar      text,
  desde      timestamptz not null,
  hasta      timestamptz not null check (hasta >= desde),
  mov_inicio uuid not null references movimientos(id),
  mov_fin    uuid not null references movimientos(id)
);
create index on intervalos (persona_id, desde);
create index on intervalos (tarea_id);

-- --------------------------------------------------------------- Auditoría
-- Una fila por cambio con sólo los campos que cambiaron. En legajos se registra
-- QUÉ campo cambió, nunca el valor (DNI, CUIL, etc.).
create table auditoria (
  id          bigint generated always as identity primary key,
  en          timestamptz not null default now(),
  actor_email citext,
  tabla       text not null,
  registro_id text not null,
  accion      text not null check (accion in ('INSERT', 'UPDATE', 'DELETE')),
  cambios     jsonb not null
);
create index on auditoria (tabla, registro_id);
create index on auditoria (en);
