#!/usr/bin/env python3
"""Lee el Excel de una OT (plantilla con hoja "Data") y genera SQL que carga en Supabase:
ficha técnica de la aeronave, datos del propietario/explotador, motores, manuales,
datos de ingreso de la OT (fecha, horas y ciclos) y los talleres de la WO-01C.

No toca las tareas: esas se cargan desde la planilla de programación o en la web.

Uso:
    python3 scripts/importar_ficha_ot.py OT_01-26-029.xlsx [otra_ot.xlsx ...] salida/fichas.sql
El SQL va en una transacción y se puede correr más de una vez (actualiza, no duplica).
"""
import datetime as dt
import re
import sys

import openpyxl

VACIOS = {"", "-", "---", "S/D", "N/A", "DETERMINAR", "#REF!", "#¡VALOR!", "#ERROR!", "NONE"}


def v(ws, celda):
    x = ws[celda].value
    if x is None:
        return None
    if isinstance(x, (dt.datetime, dt.date)):
        return x.strftime("%Y-%m-%d")
    if isinstance(x, float) and x.is_integer():
        x = int(x)
    s = str(x).strip()
    return None if s.upper() in VACIOS else s


def num(x):
    try:
        return float(str(x).replace(",", "."))
    except (TypeError, ValueError):
        return None


def q(x):
    if x is None:
        return "null"
    if isinstance(x, (int, float)):
        return repr(x)
    return "'" + str(x).replace("'", "''") + "'"


def ficha(path, sql, avisos):
    wb = openpyxl.load_workbook(path, data_only=True)
    if "Data" not in wb.sheetnames:
        avisos.append(f"{path}: no tiene hoja Data, se omite.")
        return
    d = wb["Data"]
    matricula = (v(d, "B20") or "").upper()
    numero = v(d, "B80")
    if not matricula or not numero or not re.match(r"^\d{1,2}-\d{2}-\d{3}$", numero):
        avisos.append(f"{path}: falta matrícula o número de OT válido, se omite.")
        return
    codigo = int(numero.split("-")[0])
    sql.append(f"-- {path}: OT {numero} · {matricula}")

    # Propietario (cliente por código de la OT) y explotador, si es otro.
    sql.append(
        "update clientes set " + ", ".join(f"{k} = coalesce({q(x)}, {k})" for k, x in [
            ("razon_social", v(d, "H18")), ("cuit", v(d, "H19")), ("responsable", v(d, "H20")),
            ("telefono", v(d, "H21")), ("email", v(d, "H23")), ("direccion", v(d, "H24")), ("cesa", v(d, "H38"))])
        + f" where codigo = {codigo};")
    sql.append(f"do $$ begin if not exists (select 1 from clientes where codigo = {codigo}) then "
               f"raise exception 'No existe el cliente {codigo:02d}: crealo antes en la web (Aeronaves → Clientes).'; end if; end $$;")
    explotador = v(d, "H29")
    if explotador and explotador != v(d, "H17"):
        avisos.append(f"OT {numero}: el explotador ({explotador}) no es el propietario; asignalo en la ficha de {matricula}.")

    # Aeronave.
    anio = num(v(d, "B22"))
    sql.append(
        "insert into aeronaves (matricula, cliente_id, tipo, marca, modelo, numero_serie, anio_fabricacion, cert_tipo, categoria) "
        f"select {q(matricula)}, id, {q(v(d, 'B17'))}, {q(v(d, 'B18'))}, {q(v(d, 'B19'))}, {q(v(d, 'B21'))}, "
        f"{q(int(anio) if anio else None)}, {q(v(d, 'B23'))}, {q(v(d, 'B24'))} from clientes where codigo = {codigo} "
        "on conflict (matricula) do update set tipo = excluded.tipo, marca = excluded.marca, modelo = excluded.modelo, "
        "numero_serie = excluded.numero_serie, anio_fabricacion = excluded.anio_fabricacion, "
        "cert_tipo = excluded.cert_tipo, categoria = excluded.categoria;")

    # Motores: bloque 1 desde la fila 39, bloque 2 desde la 60.
    motores = []
    for pos, f0 in ((1, 39), (2, 60)):
        modelo, serie = v(d, f"B{f0 + 2}"), v(d, f"B{f0 + 4}")
        if not modelo and not serie:
            continue
        anio_m = num(v(d, f"B{f0 + 5}"))
        sql.append(
            "insert into componentes (matricula, clase, posicion, tipo, marca, modelo, part_number, numero_serie, anio_fabricacion, cert_tipo, tbo) values ("
            + ", ".join([q(matricula), "'motor'", str(pos), q(v(d, f"B{f0}")), q(v(d, f"B{f0 + 1}")), q(modelo),
                         q(v(d, f"B{f0 + 3}")), q(serie), q(int(anio_m) if anio_m else None), q(v(d, f"B{f0 + 6}")),
                         q(v(d, f"B{f0 + 8}"))])
            + ") on conflict (matricula, clase, posicion) do update set tipo = excluded.tipo, marca = excluded.marca, "
              "modelo = excluded.modelo, part_number = excluded.part_number, numero_serie = excluded.numero_serie, "
              "anio_fabricacion = excluded.anio_fabricacion, cert_tipo = excluded.cert_tipo, tbo = excluded.tbo;")
        motores.append((pos, num(v(d, f"B{f0 + 9}")), num(v(d, f"B{f0 + 10}")), v(d, f"B{f0 + 11}")))
    if (num(v(d, "B12")) or 0) > 0:
        avisos.append(f"OT {numero}: la aeronave tiene hélices; cargalas en su ficha (la plantilla no trae sus datos en celdas fijas).")

    # Manuales (C10:F12).
    for f in (10, 11, 12):
        nombre, pn = v(d, f"C{f}"), v(d, f"D{f}")
        if nombre and pn:
            sql.append(f"delete from manuales where matricula = {q(matricula)} and nombre = {q(nombre)};")
            sql.append("insert into manuales (matricula, nombre, part_number, revision, fecha) values ("
                       + ", ".join([q(matricula), q(nombre), q(pn), q(v(d, f"E{f}")),
                                    q(v(d, f"F{f}") if re.match(r"^\d{4}-\d{2}-\d{2}$", v(d, f"F{f}") or "") else None)]) + ");")

    # Datos de ingreso de la OT, si la OT existe.
    entrada, salida_est = v(d, "B84"), v(d, "B86")
    fecha = lambda x: x if x and re.match(r"^\d{4}-\d{2}-\d{2}$", x) else None
    sql.append(
        "update ordenes_trabajo set "
        f"fecha_entrada = coalesce({q(fecha(entrada))}::date, fecha_entrada), "
        f"fecha_salida_estimada = coalesce({q(fecha(salida_est))}::date, fecha_salida_estimada), "
        f"horas_totales = coalesce({q(num(v(d, 'B25')))}, horas_totales), "
        f"ciclos_totales = coalesce({q(int(num(v(d, 'B26'))) if num(v(d, 'B26')) is not None else None)}, ciclos_totales), "
        f"intervalo_plan = coalesce({q(v(d, 'B93'))}, intervalo_plan) "
        f"where numero = {q(numero)};")
    for pos, horas, ciclos, smoh in motores:
        sql.append(
            "insert into ot_componentes (ot_id, componente_id, horas_totales, ciclos_totales, desde_overhaul) "
            f"select o.id, c.id, {q(horas)}, {q(int(ciclos) if ciclos is not None else None)}, {q(smoh)} "
            f"from ordenes_trabajo o join componentes c on c.matricula = {q(matricula)} and c.clase = 'motor' and c.posicion = {pos} "
            f"where o.numero = {q(numero)} on conflict (ot_id, componente_id) do update set horas_totales = excluded.horas_totales, "
            "ciclos_totales = excluded.ciclos_totales, desde_overhaul = excluded.desde_overhaul;")
    sql.append(f"do $$ begin if not exists (select 1 from ordenes_trabajo where numero = {q(numero)}) then "
               f"raise notice 'La OT {numero} no existe en el sistema: se cargó la aeronave, no los datos de ingreso.'; end if; end $$;")

    # Talleres de terceros de la WO-01C.
    for hoja in [h for h in wb.sheetnames if h.startswith("WO-01C")]:
        ws = wb[hoja]
        for f in range(12, 40):
            nombre, cod = v(ws, f"G{f}"), v(ws, f"H{f}")
            if nombre:
                sql.append(f"insert into talleres_terceros (nombre, codigo_anac) values ({q(nombre)}, {q(cod)}) "
                           "on conflict (nombre) do update set codigo_anac = coalesce(excluded.codigo_anac, talleres_terceros.codigo_anac);")
    avisos.append(f"OT {numero} · {matricula}: ficha, {len(motores)} motor(es) y datos de ingreso listos.")


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    *excels, salida = sys.argv[1:]
    sql, avisos = ["begin;"], []
    for x in excels:
        ficha(x, sql, avisos)
    sql.append("commit;")
    with open(salida, "w", encoding="utf-8") as f:
        f.write("\n".join(sql) + "\n")
    print(f"Listo: {salida}")
    for a in avisos:
        print("  - " + a)


if __name__ == "__main__":
    main()
