# AVEX en Supabase

Base de datos de AVEX (programación del taller, OT, personal y tiempos) en Supabase,
reemplazando Google Sheets + Apps Script.

| Carpeta | Qué hay |
| --- | --- |
| `supabase/migrations/` | El esquema: tablas, permisos (RLS) y reglas del taller. Se aplican en orden. |
| `scripts/importar_planilla.py` | Pasa los datos de la planilla `.xlsx` a un SQL para cargar. |
| `test/` | Pruebas de reglas y permisos sobre un Postgres local. |

## Qué cambia respecto de Apps Script

| Antes (Sheets + Apps Script) | Ahora (Supabase) |
| --- | --- |
| Hoja `Usuarios` + `Accesos` + `OFFICE_EMAILS`/`TV_EMAILS` | Tabla `personas` con los permisos en la misma fila |
| Legajo como JSON en una celda | Tabla `legajos` aparte, que sólo ve administración |
| `OrdenesTrabajo` con dos formas de crear OT | `ordenes_trabajo` + `crear_ot()`: número `CC-AA-NNN` (cliente, año, correlativo que vuelve a 000 después de 999) |
| El cliente se escribía a mano en cada OT | Tabla `aeronaves`: cada matrícula pertenece a un cliente, y la OT toma el cliente de la matrícula |
| `helperUserIds` "id1,id2" | Tabla `tarea_ayudantes` |
| Reprogramación anotada en el texto de Auditoría | Tabla `reprogramaciones`, motivo obligatorio |
| `Movimientos` recorrido entero en cada fichada | `movimientos` + estado actual por persona (`estado_reloj`) |
| Una fila rota frenaba Tiempos para todos | `anular_movimiento()` corrige y rehace sólo esa persona |
| `Auditoría` + `_AVEX_AuditoriaBase` + 3 disparadores | Trigger en la base: una fila por cambio, sin valores de legajo |
| Candado global de 15–20 s | Bloqueo por fila: dos personas fichando no se esperan |
| `HorasDetalle` / `HorasDiarias` regeneradas a mano | Vistas `horas_diarias` y `actividad_actual`, siempre al día |

Funciones que llama la web (con `supabase.rpc(...)`):

- **`crear_ot`**: crea una OT a partir de la matrícula. Si la aeronave es nueva, pide el código de cliente (y el nombre, si el cliente también es nuevo). Si se llama otra vez con la misma solicitud, devuelve la misma OT. El último correlativo está en `contador_ot` y sólo administración lo ajusta.
- **`reprogramar_tarea`**: cambia las fechas TO; el motivo es obligatorio.
- **`terminar_tarea_oficina`**: "Marcar hecha" desde Oficina.
- **`fichar`**: entrada, break, volver, salida, iniciar, detener y terminar.
- **`qr_presencia`**: el QR de la TV.
- **`anular_movimiento`**: corrige una fichada (sólo administración).

Lo demás (listar y editar tareas, personal, OT) se hace directo sobre las tablas. Los permisos los controla la base.

## Puesta en marcha

1. **Crear el proyecto** en supabase.com, con una cuenta del dominio de AVEX (no una Gmail personal).
   Región: *South America (São Paulo)*, la más cercana.
2. **Aplicar las migraciones**: en *SQL Editor*, pegar y ejecutar en orden los 6 archivos de
   `supabase/migrations/`. Con la CLI: `supabase link` y `supabase db push`.
3. **Guardar el secreto del QR** en *SQL Editor*. Usá una clave nueva, no la de Apps Script, que quedó expuesta:
   ```sql
   select vault.create_secret(encode(gen_random_bytes(32), 'hex'), 'avex_qr_key');
   ```
4. **Login con Google**: *Authentication → Providers → Google*.
   - Creá un Client ID y un secret **nuevos** en Google Cloud.
   - Agregá como URI de redirección autorizada la que muestra Supabase.
   - Deshabilitá el proveedor *Email*, para que sólo entren cuentas de Google.
5. **Importar la planilla**:
   ```bash
   pip install openpyxl
   python3 scripts/importar_planilla.py "AVEX · Programación del taller.xlsx" salida/importacion.sql
   ```
   - Antes, cargá en `scripts/correcciones.json` las correcciones conocidas: matrícula de una OT
     (ya está `01-26-040` → LV-RED) y nombres de clientes por código.
   - Leé la lista "Revisá" que imprime el script.
   - Pegá `salida/importacion.sql` en el SQL Editor y ejecutalo.
   - **Borrá ese archivo después**: contiene DNI y CUIL.
   - Todo va en una sola transacción: si algo falla, no se carga nada.
6. **Revisar en la base** lo que el script marcó: permisos de quienes no tenían fila en `Accesos`, y las OT con `revisar` no vacío.
7. **PDF y documentos de legajo**: siguen en Drive. Sus ids quedaron en `tareas.pdf_drive_id_viejo` y en `legajo_documentos.ruta_storage` (`drive:<id>`). Hay que subirlos a los buckets `tareas` y `legajos`.

8. **Publicar la web** (`web/`) en Cloudflare Pages:
   - *Build command*: `npm run build` · *Build output*: `dist` · *Root directory*: `web`.
   - Variables: `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` (están en *Project Settings → API*). La clave anon es pública: lo que cada uno puede ver lo decide la base.
   - En Supabase, *Authentication → URL Configuration*: poné la dirección de Pages como *Site URL* y agregala en *Redirect URLs* (con `/**` al final).
   - La TV del hangar abre `/tv` con una cuenta que tenga permiso TV.

## La web

| Página | Quién | Qué hace |
| --- | --- | --- |
| `/trabajo` | Mi trabajo | Entrada/break/salida con el QR de la TV; iniciar, detener y terminar tareas; QR de tarea (`?tarea=`); pedir materiales. |
| `/tv` | TV | QR de presencia que se renueva solo, quién está y en qué tarea, lo programado para hoy. |
| `/oficina` | Oficina técnica y RT | Programación: tabla y Gantt arrastrable (pide motivo), filtros, agrupar por persona, crear/editar, reprogramar, bloquear, marcar hecha, QR, CSV. |
| `/ot` y `/ot/:id` | Oficina técnica y RT | OT por matrícula (CC-AA-NNN). Detalle: datos de ingreso (fechas, TT y ciclos de célula y motores), tareas WO-01B con MH RT / Of. Técnica / real, terceros WO-01C, materiales. |
| `/ot/:id/imprimir` | Oficina técnica y RT | Paquete para imprimir o guardar en PDF: WO-01A, WO-01B con QR por tarea, WO-01C y listado de materiales. |
| `/aeronaves` | Oficina técnica y RT | Ficha técnica, motores, hélices, manuales; clientes con razón social, CUIT, responsable y CESA. |
| `/inspeccion` | Inspector | Firma la inspección de las tareas terminadas (queda quién y cuándo). |
| `/compras` | Compras | Repuestos, consumibles y herramientas: a pedir → pedido → recibido → entregado; origen (cliente / compra / stock) y trazabilidad (S/N, lote, certificado). |
| `/stock` | Compras | Catálogo de artículos, existencias por lote y vencimiento, entradas, salidas y ajustes (no se borran). |
| `/tiempos` | Oficina | Horas por día y persona, o por tarea; CSV. |
| `/personal` | Admin | Personas, permisos (Mi trabajo, Oficina técnica, RT, Inspector, Compras, TV, Admin), legajo y documentos. |

Las MH estimadas del RT sólo las carga quien tiene permiso RT; la inspección sólo con "Inspeccionar".

**Fichas desde los Excel de OT**: `python3 scripts/importar_ficha_ot.py OT_xx.xlsx [...] salida/fichas.sql`
lee la hoja Data y la WO-01C y genera SQL con la ficha de la aeronave, el propietario, los motores,
los manuales, los datos de ingreso de la OT y los talleres de terceros. Se puede correr más de una vez.

Para trabajar en local: `cd web && cp .env.example .env` (completar), `npm install`, `npm run dev`.

## Pruebas

Con un Postgres 15+ local:

```bash
PGHOST=localhost PGUSER=postgres test/correr_pruebas.sh
```

`test/stub_supabase.sql` imita lo mínimo de Supabase (login, Vault, Storage) para poder probar
fuera de Supabase. No se ejecuta en Supabase.

La web: `cd web && npm run probar` recorre todas las páginas en Chromium con la API simulada
y revisa las acciones principales (fichar con QR, dependencia, versión al guardar, número de OT).

## Pendiente

- Subir y ver el PDF de cada tarea desde Oficina (bucket `tareas`).
- Exportar el Gantt a PDF.
- Mover los PDF de Drive a Storage.
- Cierre automático de jornadas que quedaron abiertas (hoy hay breaks de varios días porque alguien no marcó "Volver" o "Salida").
