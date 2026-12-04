#!/usr/bin/env python3
"""Convierte la planilla de AVEX (.xlsx) en un archivo SQL para cargar en Supabase.

Uso:
    python3 scripts/importar_planilla.py "AVEX · Programación del taller.xlsx" salida/importacion.sql
    python3 scripts/importar_planilla.py planilla.xlsx salida.sql --admin info@avexairservice.com

Después: Supabase → SQL Editor → pegar el contenido de salida.sql → Run.
Todo va en una sola transacción: si algo falla, no se carga nada.

ATENCIÓN: el SQL generado contiene datos de legajo (DNI, CUIL, etc.).
No lo subas a un repositorio ni lo compartas; borralo después de cargarlo.
"""
import argparse
import datetime as dt
import json
import re
import sys
import uuid
from collections import Counter, defaultdict

import openpyxl

NS = uuid.UUID("6f1d2a4e-8c1b-4f7e-9a51-3d2b7c0e9f11")  # ids estables para lo que no tenía UUID
UUID_RE = re.compile(r"^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$", re.I)
OT_RE = re.compile(r"^(\d{1,2})-(\d{2})-(\d{3})$")
ZONA = dt.timezone(dt.timedelta(hours=-3))  # Argentina, sin horario de verano


def q(v):
    """Literal SQL."""
    if v is None or v == "":
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return str(v)
    if isinstance(v, (list, tuple)):
        return "array[" + ",".join(q(x) for x in v) + "]::text[]" if v else "'{}'"
    return "'" + str(v).replace("'", "''") + "'"


def qs(v):
    """Literal de texto obligatorio: vacío es '' (no null)."""
    return q(v) if v not in (None, "") else "''"


def qd(v, defecto="now()"):
    """Literal o el valor por defecto de la columna."""
    return q(v) if v not in (None, "") else defecto


def texto(v):
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return str(v).strip()


def fecha(v):
    if v is None or v == "":
        return None
    if isinstance(v, dt.datetime):
        return v.date().isoformat()
    if isinstance(v, dt.date):
        return v.isoformat()
    s = str(v).strip()
    if re.match(r"^\d{4}-\d{2}-\d{2}$", s):
        return s
    m = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{2,4})$", s)
    if m:
        y = int(m.group(3)) + (2000 if len(m.group(3)) == 2 else 0)
        return f"{y:04d}-{int(m.group(2)):02d}-{int(m.group(1)):02d}"
    return None


def hora(v):
    s = texto(v)
    if isinstance(v, dt.time):
        return v.strftime("%H:%M")
    return s if re.match(r"^([01]\d|2[0-3]):[0-5]\d$", s) else "00:00"


def instante(utc, dia):
    """timestamptz: el UTC exacto si está, si no el día a las 00:00 de Argentina."""
    s = texto(utc)
    if s:
        return s
    d = fecha(dia)
    return f"{d} 00:00:00-03" if d else None


def filas(ws):
    encabezado = [texto(c.value) for c in ws[1]]
    for fila in ws.iter_rows(min_row=2, values_only=True):
        r = dict(zip(encabezado, fila))
        if any(v not in (None, "") for v in fila):
            yield r


def uid(valor):
    s = texto(valor)
    return s.lower() if UUID_RE.match(s) else str(uuid.uuid5(NS, s))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("xlsx")
    ap.add_argument("salida")
    ap.add_argument("--correcciones", default=str(__import__("pathlib").Path(__file__).with_name("correcciones.json")),
                    help="archivo con correcciones de OT y nombres de clientes")
    ap.add_argument("--admin", default="info@avexairservice.com",
                    help="email de la cuenta administradora (se crea si no está en Usuarios)")
    a = ap.parse_args()

    wb = openpyxl.load_workbook(a.xlsx, data_only=True)
    sql = ["begin;"]
    avisos = []

    # ------------------------------------------------------------ Personal
    accesos = {texto(r["personId"]): r for r in filas(wb["Accesos"])} if "Accesos" in wb.sheetnames else {}
    personas = {}
    for r in filas(wb["Usuarios"]):
        pid = texto(r["id"]).lower()
        email = texto(r["email"]).lower()
        acc = accesos.get(pid)
        if acc is None:
            avisos.append(f"Permisos: {r['name']} no tenía fila en Accesos; queda sólo con 'Mi trabajo'. Revisalo en Personal.")
        habilitado = acc is None or texto(acc["enabled"]) == "true"
        es_admin = email == a.admin.lower()
        p = dict(id=pid, nombre=texto(r["name"]), email=email, activo=texto(r["active"]) == "true",
                 oficina=es_admin or (habilitado and acc is not None and texto(acc["office"]) == "true"),
                 tv=es_admin or (habilitado and acc is not None and texto(acc["tv"]) == "true"),
                 trabajo=habilitado and (acc is None or texto(acc["work"]) == "true"),
                 admin=es_admin, legajo=texto(r.get("legajo")))
        personas[pid] = p
    if not any(p["admin"] for p in personas.values()):
        pid = str(uuid.uuid5(NS, a.admin.lower()))
        personas[pid] = dict(id=pid, nombre="Administración", email=a.admin.lower(), activo=True,
                             oficina=True, tv=True, trabajo=False, admin=True, legajo="")
        avisos.append(f"Se creó la cuenta administradora {a.admin} (no estaba en Usuarios).")

    for p in personas.values():
        sql.append("insert into personas (id, nombre, email, activo, puede_oficina, puede_tv, puede_trabajo, es_admin) values ("
                   + ",".join(q(x) for x in [p["id"], p["nombre"], p["email"], p["activo"], p["oficina"], p["tv"], p["trabajo"], p["admin"]]) + ")"
                   # Si ya se dio de alta a mano (por ejemplo la cuenta admin), toma el id de la
                   # planilla y suma permisos, sin quitar ninguno.
                   " on conflict (email) do update set id = excluded.id, nombre = excluded.nombre,"
                   " activo = personas.activo or excluded.activo,"
                   " puede_oficina = personas.puede_oficina or excluded.puede_oficina,"
                   " puede_tv = personas.puede_tv or excluded.puede_tv,"
                   " puede_trabajo = personas.puede_trabajo or excluded.puede_trabajo,"
                   " es_admin = personas.es_admin or excluded.es_admin;")
        if p["legajo"]:
            try:
                L = json.loads(p["legajo"])
            except ValueError:
                avisos.append(f"Legajo de {p['nombre']}: formato inválido, no se importó.")
                continue
            lic = [x for x in (L.get("licenses") or []) if x in ("A", "B", "C")]
            sql.append("insert into legajos (persona_id, dni, cuil, domicilio, telefono, cma_vence, licencias) values ("
                       + ",".join([q(p["id"]), q(L.get("dni")), q(L.get("cuil")), q(L.get("address")), q(L.get("phone")),
                                   q(fecha(L.get("cmaExpires"))), q(lic)]) + ");")
            for d in L.get("docs") or []:
                sql.append("insert into legajo_documentos (persona_id, categoria, titulo, nombre_archivo, ruta_storage, mime, subido_en) values ("
                           + ",".join([q(p["id"]), q(d.get("category")), q(d.get("title") or d.get("name")), q(d.get("name")),
                                       q("drive:" + texto(d.get("id"))), q(d.get("mime")), qd(d.get("uploadedAt"))]) + ");")
            if L.get("docs"):
                avisos.append(f"Legajo de {p['nombre']}: {len(L['docs'])} archivo(s) siguen en Drive (ruta 'drive:<id>'); hay que subirlos al bucket 'legajos'.")

    # ------------------------------------------------------- Clientes y OT
    # Número CC-AA-NNN: CC = cliente, AA = año, NNN = correlativo.
    # "1-26-040" y "01-26-040" son la misma OT: se unen en la forma con 2 dígitos.
    tareas_hoja = list(filas(wb["Tareas AVEX"]))
    ot_hoja = list(filas(wb["OrdenesTrabajo"])) if "OrdenesTrabajo" in wb.sheetnames else []
    corr = json.load(open(a.correcciones, encoding="utf-8")) if a.correcciones else {}
    matricula_fija = {k.upper(): v.upper() for k, v in corr.get("matricula_ot", {}).items()}
    nombres = {int(k): v for k, v in corr.get("nombres_clientes", {}).items()}
    renombrar = {k.upper(): v.upper() for k, v in corr.get("renombrar_ot", {}).items()}
    cliente_nave = {k.upper(): v for k, v in corr.get("cliente_aeronave", {}).items()}
    for v in cliente_nave.values():
        nombres.setdefault(int(v["codigo"]), v.get("nombre"))

    def normalizar(numero):
        m = OT_RE.match(numero)
        clave = f"{int(m.group(1)):02d}-{m.group(2)}-{m.group(3)}" if m else numero.upper()
        return renombrar.get(clave, clave)

    ots, alias = {}, {}
    def ot_de(numero, fila=None):
        clave = normalizar(numero)
        alias[numero.upper()] = clave
        o = ots.setdefault(clave, dict(id=str(uuid.uuid5(NS, "ot:" + clave)), numero=clave, filas=[],
                                       originales=set(), matriculas=Counter()))
        o["originales"].add(numero)
        if fila:
            o["filas"].append(fila)
            if texto(fila.get("matricula")):
                o["matriculas"][texto(fila["matricula"]).upper()] += 1
        return o

    for r in ot_hoja:
        if texto(r["numero"]):
            ot_de(texto(r["numero"]), r)
    for r in tareas_hoja:
        if texto(r["ot"]):
            o = ot_de(texto(r["ot"]))
            if texto(r["aircraft"]):
                o["matriculas"][texto(r["aircraft"]).upper()] += 1

    clientes, aeronaves = {}, {}
    for o in sorted(ots.values(), key=lambda o: o["numero"]):
        # La fila más completa de la hoja (la que tiene cliente) define id, fecha y descripción.
        f = max(o["filas"], key=lambda r: bool(texto(r.get("clienteNombre"))), default={})
        if f and texto(f.get("id")):
            o["id"] = texto(f["id"]).lower()
        cambiados = {n for n in o["originales"] if n.upper() != o["numero"] and OT_RE.match(n)
                     and f"{int(OT_RE.match(n).group(1)):02d}-{OT_RE.match(n).group(2)}-{OT_RE.match(n).group(3)}" != o["numero"]}
        if cambiados:
            avisos.append(f"OT {o['numero']}: renombrada desde {sorted(cambiados)}.")
        if len(o["originales"]) > 1:
            avisos.append(f"OT {o['numero']}: se unieron {sorted(o['originales'])} (son la misma OT).")
        m = OT_RE.match(o["numero"])
        revisar = None
        if not m:
            o.update(tipo="interna", anio=None, correlativo=None, matricula=None, cliente=None)
            if o["numero"] not in ("TALLER", "PAÑOL"):
                avisos.append(f"OT '{o['numero']}' no tiene formato CC-AA-NNN; se cargó como interna.")
        else:
            codigo, anio, corr_ = int(m.group(1)), int(m.group(2)), int(m.group(3))
            o.update(tipo="cliente", anio=anio, correlativo=corr_)
            if o["numero"] in matricula_fija:
                o["matricula"] = matricula_fija[o["numero"]]
                if set(o["matriculas"]) - {o["matricula"]}:
                    avisos.append(f"OT {o['numero']}: matrícula corregida a {o['matricula']} (la planilla tenía {dict(o['matriculas'])}).")
            elif o["matriculas"]:
                o["matricula"] = o["matriculas"].most_common(1)[0][0]
                if len(o["matriculas"]) > 1:
                    revisar = f"matrículas distintas en la planilla {dict(o['matriculas'])}"
            else:
                o["matricula"] = None
                revisar = "sin matrícula"
            if anio not in (25, 26):
                revisar = (revisar + "; " if revisar else "") + f"año {anio:02d} poco probable"
            # El cliente sale de la aeronave; el número conserva el prefijo con el que se emitió.
            if o["matricula"] in cliente_nave:
                codigo = int(cliente_nave[o["matricula"]]["codigo"])
                if codigo != int(m.group(1)):
                    avisos.append(f"OT {o['numero']}: {o['matricula']} es del cliente {codigo:02d}; el número conserva el {int(m.group(1)):02d} con que se emitió.")
            if codigo not in clientes:
                nombre = nombres.get(codigo) or f"Cliente {codigo:02d}"
                clientes[codigo] = dict(id=str(uuid.uuid5(NS, f"cliente:{codigo}")), codigo=codigo, nombre=nombre)
                if not nombres.get(codigo):
                    avisos.append(f"Cliente {codigo:02d}: la planilla no tiene su nombre; quedó '{nombre}'. "
                                  "Cargalo en correcciones.json → nombres_clientes o editalo después.")
            o["cliente"] = clientes[codigo]
            if o["matricula"]:
                previo = aeronaves.setdefault(o["matricula"], codigo)
                if previo != codigo:
                    revisar = (revisar + "; " if revisar else "") + f"{o['matricula']} figura también con el cliente {previo:02d}"
            nombre_hoja = texto(f.get("clienteNombre"))
            if nombre_hoja and nombre_hoja.lower() != o["cliente"]["nombre"].lower():
                avisos.append(f"OT {o['numero']}: la planilla tenía el cliente '{nombre_hoja}' (código {texto(f.get('clienteCodigo')) or '?'}), "
                              f"pero por el número es el cliente {codigo:02d}. Confirmá el nombre.")
        if revisar:
            avisos.append(f"OT {o['numero']} marcada para revisar: {revisar}.")
        o.update(revisar=revisar, fila=f)

    for c in clientes.values():
        sql.append(f"insert into clientes (id, codigo, nombre) values ({q(c['id'])},{q(c['codigo'])},{q(c['nombre'])});")
    for mat, codigo in aeronaves.items():
        sql.append(f"insert into aeronaves (matricula, cliente_id) values ({q(mat)},{q(clientes[codigo]['id'])});")
    for o in ots.values():
        f = o["fila"]
        sql.append("insert into ordenes_trabajo (id, tipo, numero, anio, correlativo, matricula, cliente_id, fecha_apertura, descripcion, estado, revisar, creado_en) values ("
                   + ",".join([q(o["id"]), q(o["tipo"]), q(o["numero"]), q(o["anio"]), q(o["correlativo"]), q(o["matricula"]),
                               q(o["cliente"]["id"] if o["cliente"] else None), q(fecha(f.get("fechaApertura"))), qs(texto(f.get("descripcion"))),
                               q(texto(f.get("estado")) or "Abierta"), q(o["revisar"]), qd(texto(f.get("creadoUTC")))])
                   + ");")
    ultimo = max((o["correlativo"] for o in ots.values() if o["correlativo"] is not None), default=0)
    sql.append(f"update contador_ot set ultimo = {ultimo};")
    avisos.append(f"Contador de OT: la próxima será la {ultimo + 1:03d}. Si ya usaron números más altos fuera del sistema, ajustalo en contador_ot.")

    # --------------------------------------------------------------- Tareas
    ids = {texto(r["id"]): uid(r["id"]) for r in tareas_hoja if texto(r["id"])}
    dependencias, ayudantes = [], []
    estados = {"Programada", "En curso", "Bloqueada", "Terminada"}
    for r in tareas_hoja:
        if not texto(r["id"]):
            continue
        tid = ids[texto(r["id"])]
        estado = texto(r["status"]) if texto(r["status"]) in estados else "Programada"
        if estado == "Bloqueada":
            estado = "Programada"
        avance = 100 if estado == "Terminada" else max(0, min(100, int(float(texto(r["progress"]) or 0))))
        resp = texto(r.get("assigneeUserId")).lower()
        if resp and resp not in personas:
            avisos.append(f"Tarea '{texto(r['title'])}': el responsable {resp} no existe en Usuarios; quedó como texto.")
            resp = ""
        ini, fin = fecha(r["start"]), fecha(r["end"])
        pini, pfin = fecha(r.get("budgetStart")) or ini, fecha(r.get("budgetEnd")) or fin
        hi, hf = hora(r.get("startTime")), hora(r.get("endTime"))
        phi, phf = hora(r.get("budgetStartTime")), hora(r.get("budgetEndTime"))
        if ini and fin and (fin, hf) < (ini, hi):
            avisos.append(f"Tarea '{texto(r['title'])}': fin TO antes del inicio; se igualó el fin al inicio.")
            fin, hf = ini, hi
        if pini and pfin and (pfin, phf) < (pini, phi):
            avisos.append(f"Tarea '{texto(r['title'])}': fin RT antes del inicio; se igualó el fin al inicio.")
            pfin, phf = pini, phi
        real_ini = instante(r.get("actualStartUTC"), r.get("actualStart"))
        real_fin = instante(r.get("completedUTC"), r.get("completedOn"))
        if real_ini and real_fin and real_fin < real_ini:
            avisos.append(f"Tarea '{texto(r['title'])}': fin real antes del inicio real; se dejó sólo el fin.")
            real_ini = None
        dias = sorted({d for d in (fecha(x) for x in texto(r.get("plannedDays")).split(",")) if d})
        ot = ots[alias[texto(r["ot"]).upper()]] if texto(r["ot"]) else None
        sql.append(
            "insert into tareas (id, legacy_id, legacy_numero, ot_id, codigo, titulo, descripcion, responsable_id, responsable_texto,"
            " estado, avance, terceros, requiere_materiales, programado_inicio, programado_inicio_hora, programado_fin, programado_fin_hora,"
            " presupuesto_inicio, presupuesto_inicio_hora, presupuesto_fin, presupuesto_fin_hora, dias_planificados, inicio_real, fin_real,"
            " pdf_nombre, pdf_drive_id_viejo) values ("
            + ",".join([q(tid), q(texto(r["id"])), q(texto(r.get("legacyNumber"))), q(ot["id"] if ot else None), q(texto(r.get("taskCode"))),
                        q(texto(r["title"]) or "(sin título)"), qs(texto(r.get("description"))), q(resp or None),
                        q(None if resp else texto(r.get("assignee")) or None), q(estado), q(avance),
                        q(texto(r.get("thirdParty")) == "true"), q(texto(r.get("requiresMaterials")) == "true"),
                        q(ini), q(hi), q(fin), q(hf), q(pini), q(phi), q(pfin), q(phf),
                        (("array[" + ",".join(q(d) for d in dias) + "]::date[]") if dias else "'{}'"),
                        q(real_ini), q(real_fin), q(texto(r.get("pdfName"))), q(texto(r.get("pdfId")))])
            + ");")
        dep = texto(r.get("dependsOn"))
        if dep:
            if dep in ids:
                dependencias.append((tid, ids[dep]))
            else:
                avisos.append(f"Tarea '{texto(r['title'])}': dependía de una tarea que ya no existe ({dep}); se quitó.")
        for h in texto(r.get("helperUserIds")).split(","):
            h = h.strip().lower()
            if not h or h == resp:
                continue
            if h in personas and personas[h]["activo"]:
                ayudantes.append((tid, h))
            else:
                avisos.append(f"Tarea '{texto(r['title'])}': ayudante {h} inexistente o inactivo; se quitó.")
        if texto(r.get("pdfId")):
            avisos.append(f"Tarea '{texto(r['title'])}': el PDF sigue en Drive; hay que subirlo al bucket 'tareas'.")
    for tid, dep in dependencias:
        sql.append(f"update tareas set depende_de = {q(dep)} where id = {q(tid)};")
    for tid, h in ayudantes:
        sql.append(f"insert into tarea_ayudantes (tarea_id, persona_id) values ({q(tid)},{q(h)}) on conflict do nothing;")

    # ----------------------------------------------------------- Movimientos
    con_reloj = set()
    if "Movimientos" in wb.sheetnames:
        for r in filas(wb["Movimientos"]):
            persona = texto(r["personaId"]).lower()
            oficina = persona.startswith("oficina:")
            if not oficina and persona not in personas:
                avisos.append(f"Movimiento {texto(r['id'])}: persona {persona} inexistente; no se importó.")
                continue
            tarea = ids.get(texto(r.get("tareaId")))
            sql.append("insert into movimientos (id, en, persona_id, actor_email, accion, lugar, tarea_id, tarea_titulo, solicitud_id, dependencia_aceptada) values ("
                       + ",".join([q(uid(r["id"])), q(texto(r["fechaUTC"])), q(None if oficina else persona), q(texto(r["email"]).lower()),
                                   q(texto(r["accion"])), q(texto(r.get("lugarId")) or None), q(tarea),
                                   q(texto(r.get("tarea")) or None), q(uid(r["solicitudId"])),
                                   q(texto(r.get("dependenciaAceptada")) == "true")]) + ");")
            if not oficina:
                con_reloj.add(persona)
    for p in sorted(con_reloj):
        sql.append(f"select reconstruir_reloj({q(p)});")

    sql.append("commit;")
    with open(a.salida, "w", encoding="utf-8") as f:
        f.write("-- Generado por scripts/importar_planilla.py. CONTIENE DATOS PERSONALES: borralo después de cargarlo.\n")
        f.write("\n".join(sql) + "\n")

    print(f"Listo: {a.salida}")
    print(f"  {len(personas)} personas, {len(clientes)} clientes, {len(aeronaves)} aeronaves, {len(ots)} OT, {len(ids)} tareas, "
          f"{len(ayudantes)} ayudantes, {len(dependencias)} dependencias, {sum(s.startswith('insert into movimientos') for s in sql)} movimientos")
    print("No se importan: Auditoría (queda en la planilla como archivo histórico) ni las hojas viejas Tiempos/Presencia/HorasDetalle/HorasDiarias (se regeneran).")
    if avisos:
        print(f"\nRevisá ({len(avisos)}):")
        for x in avisos:
            print("  - " + x)


if __name__ == "__main__":
    sys.exit(main())
