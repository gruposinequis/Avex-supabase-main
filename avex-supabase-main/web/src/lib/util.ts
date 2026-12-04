// Utilidades de fechas, errores y textos.

export const ZONA = 'America/Argentina/Buenos_Aires'

/** Fecha de hoy en Argentina, yyyy-mm-dd. */
export function hoy(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(new Date())
}

export function sumarDias(dia: string, n: number): string {
  const d = new Date(dia + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(hasta + 'T12:00:00Z') - Date.parse(desde + 'T12:00:00Z')) / 86400000)
}

/** Lunes de la semana de un día. */
export function lunes(dia: string): string {
  const d = new Date(dia + 'T12:00:00Z')
  return sumarDias(dia, -((d.getUTCDay() + 6) % 7))
}

export function fechaCorta(dia: string | null | undefined): string {
  if (!dia) return '—'
  const [y, m, d] = dia.split('-')
  return `${d}/${m}/${y.slice(2)}`
}

export function nombreDia(dia: string): string {
  return new Intl.DateTimeFormat('es-AR', { weekday: 'short', timeZone: 'UTC' }).format(new Date(dia + 'T12:00:00Z'))
}

export function hora(h: string | null | undefined): string {
  return (h ?? '00:00').slice(0, 5)
}

export function horaDe(instante: string): string {
  return new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', timeZone: ZONA }).format(new Date(instante))
}

export function duracion(segundos: number): string {
  const s = Math.max(0, Math.floor(segundos))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60)
  return `${h}:${String(m).padStart(2, '0')}`
}

export function horasDecimales(h: number): string {
  return h.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** Id para que un reintento de la misma acción no se duplique. */
export function nuevaSolicitud(): string {
  return crypto.randomUUID()
}

/** Mensaje legible de un error de Supabase / Postgres. */
export function mensajeError(e: unknown): string {
  const m = (e as { message?: string })?.message ?? String(e)
  if (/Could not find the (table|function)|schema cache/i.test(m))
    return 'La base de datos no está actualizada: falta correr en Supabase (SQL Editor) la última migración de supabase/migrations.'
  if (/row-level security/i.test(m)) return 'No tenés permiso para hacer esto.'
  if (/violates foreign key constraint .*depende_de/i.test(m)) return 'Hay tareas que dependen de esta. Quitá primero esa dependencia.'
  if (/violates foreign key/i.test(m)) return 'Hay datos vinculados que impiden esta operación.'
  if (/duplicate key value .*email/i.test(m)) return 'Ese correo ya pertenece a otra persona, incluso si está inactiva.'
  if (/duplicate key/i.test(m)) return 'Ya existe un registro con esos datos.'
  if (/violates check constraint .*motivo_bloqueo|estado <> 'Bloqueada'/i.test(m)) return 'Indicá el motivo del bloqueo.'
  if (/violates check constraint/i.test(m)) return 'Revisá los datos: hay fechas o valores que no son válidos.'
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Sin conexión. Revisá internet y volvé a intentar.'
  return m
}

/** Descarga un texto como archivo (CSV con BOM para que Excel respete los acentos). */
export function descargar(nombre: string, contenido: string, tipo = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob(['﻿' + contenido], { type: tipo }))
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function csv(filas: (string | number | null | undefined)[][]): string {
  return filas.map(f => f.map(v => {
    const s = v == null ? '' : String(v)
    const seguro = /^[=+\-@]/.test(s) ? "'" + s : s   // evita fórmulas al abrir en Excel
    return /[";\n]/.test(seguro) ? '"' + seguro.replace(/"/g, '""') + '"' : seguro
  }).join(';')).join('\n')
}

type ConOt = { item?: number | null; programado_inicio: string | null; titulo: string; ordenes_trabajo?: { numero: string } | null }

/** Clave para ordenar OT: año y correlativo (CC-AA-NNN); internas (TALLER, PAÑOL) y sin OT al final. */
export function claveOt(numero: string | null | undefined): string {
  if (!numero) return '9~'
  const m = /^(\d{2})-(\d{2})-(\d{3})$/.exec(numero)
  return m ? `0${m[2]}${m[3]}${m[1]}` : '1' + numero
}

/** Tareas agrupadas por OT y, dentro de cada OT, por ítem y fecha. */
export function ordenarPorOt<T extends ConOt>(tareas: T[]): T[] {
  return [...tareas].sort((a, b) =>
    claveOt(a.ordenes_trabajo?.numero).localeCompare(claveOt(b.ordenes_trabajo?.numero))
    || (a.item ?? 999) - (b.item ?? 999)
    || (a.programado_inicio ?? '9').localeCompare(b.programado_inicio ?? '9')
    || a.titulo.localeCompare(b.titulo))
}
