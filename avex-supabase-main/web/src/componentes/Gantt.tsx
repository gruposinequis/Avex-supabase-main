import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import type { Tarea } from '../lib/tipos'
import { fechaCorta, hoy, lunes, nombreDia, ordenarPorOt, sumarDias } from '../lib/util'

type Fila = Tarea & { ordenes_trabajo?: { numero: string; matricula?: string | null } | null }
type Arrastre = { id: string; modo: 'mover' | 'fin'; x0: number; ancho: number; delta: number }

/**
 * Gantt por días. Barra = TO (programación vigente); línea dorada = RT (programación original).
 * Si se puede editar: arrastrar la barra la mueve, arrastrar su borde derecho cambia el fin.
 * Al soltar se llama a `mover`, que pide el motivo (toda reprogramación queda registrada).
 */
export default function Gantt({ tareas, abrir, mover, nombres, tv }: {
  tareas: Fila[]
  abrir?: (t: Fila) => void
  mover?: (t: Fila, inicio: string, fin: string) => void
  nombres?: Map<string, string>        // para agrupar por persona
  tv?: boolean                         // pantalla del hangar: sin controles, desde ayer, 3 semanas, con responsable
}) {
  const [desde, setDesde] = useState(() => tv ? sumarDias(hoy(), -1) : sumarDias(lunes(hoy()), -7))
  const [agrupar, setAgrupar] = useState<'ot' | 'persona' | ''>('ot')
  const [arr, setArr] = useState<Arrastre | null>(null)
  const movido = useRef(false)
  const dias = Array.from({ length: tv ? 21 : 35 }, (_, i) => sumarDias(desde, i))
  const hasta = dias[dias.length - 1]
  const hoyDia = hoy()

  let visibles = tareas.filter(t => {
    const i = t.programado_inicio ?? t.presupuesto_inicio, f = t.programado_fin ?? t.presupuesto_fin
    return i && f && f >= desde && i <= hasta
  })
  const persona = (t: Fila) => (t.responsable_id && nombres?.get(t.responsable_id)) || t.responsable_texto || 'Sin asignar'
  const otDe = (t: Fila) => t.ordenes_trabajo ? `OT ${t.ordenes_trabajo.numero}${t.ordenes_trabajo.matricula ? ' · ' + t.ordenes_trabajo.matricula : ''}` : 'Sin OT'
  if (agrupar === 'ot') visibles = ordenarPorOt(visibles)
  if (agrupar === 'persona') visibles = [...visibles].sort((a, b) => persona(a).localeCompare(persona(b)))

  function rango(t: Fila): [string | null, string | null] {
    if (!arr || arr.id !== t.id || !t.programado_inicio || !t.programado_fin) return [t.programado_inicio, t.programado_fin]
    if (arr.modo === 'mover') return [sumarDias(t.programado_inicio, arr.delta), sumarDias(t.programado_fin, arr.delta)]
    const fin = sumarDias(t.programado_fin, arr.delta)
    return [t.programado_inicio, fin < t.programado_inicio ? t.programado_inicio : fin]
  }

  // Al mover la barra, la celda donde empezó puede desaparecer: se escucha en la ventana.
  function empezar(e: PointerEvent<HTMLDivElement>, t: Fila, dia: string) {
    if (!mover || t.estado === 'Terminada' || !t.programado_inicio || !t.programado_fin || e.button !== 0) return
    e.preventDefault()
    const celda = e.currentTarget.getBoundingClientRect()
    const modo: Arrastre['modo'] = dia === t.programado_fin && e.clientX > celda.right - celda.width / 3 ? 'fin' : 'mover'
    let actual: Arrastre = { id: t.id, modo, x0: e.clientX, ancho: celda.width, delta: 0 }
    movido.current = false
    setArr(actual)
    const seguir = (ev: globalThis.PointerEvent) => {
      const delta = Math.round((ev.clientX - actual.x0) / actual.ancho)
      if (delta !== actual.delta) { movido.current = true; actual = { ...actual, delta }; setArr(actual) }
    }
    const soltar = () => {
      window.removeEventListener('pointermove', seguir)
      window.removeEventListener('pointerup', soltar)
      setArr(null)
      if (actual.delta === 0 || !t.programado_inicio || !t.programado_fin) return
      if (actual.modo === 'mover') mover(t, sumarDias(t.programado_inicio, actual.delta), sumarDias(t.programado_fin, actual.delta))
      else {
        const fin = sumarDias(t.programado_fin, actual.delta)
        mover(t, t.programado_inicio, fin < t.programado_inicio ? t.programado_inicio : fin)
      }
    }
    window.addEventListener('pointermove', seguir)
    window.addEventListener('pointerup', soltar)
  }

  let grupoAnterior = ''
  return (
    <div>
      {!tv && <div className="fila" style={{ marginBottom: '.5rem' }}>
        <button onClick={() => setDesde(sumarDias(desde, -7))}>← Semana</button>
        <button onClick={() => setDesde(sumarDias(lunes(hoy()), -7))}>Hoy</button>
        <button onClick={() => setDesde(sumarDias(desde, 7))}>Semana →</button>
        <span className="muted chico">{fechaCorta(desde)} – {fechaCorta(hasta)} · {visibles.length} tareas</span>
        <span className="espacio" />
        <label className="check">Agrupar
          <select value={agrupar} onChange={e => setAgrupar(e.target.value as typeof agrupar)} aria-label="Agrupar">
            <option value="ot">por OT</option>
            {nombres && <option value="persona">por persona</option>}
            <option value="">sin agrupar</option>
          </select></label>
      </div>}
      <div className="gantt panel" style={arr ? { userSelect: 'none' } : undefined}>
        <div className="gantt-grilla" style={{ gridTemplateColumns: tv ? `minmax(240px, 30%) repeat(${dias.length}, minmax(1.7rem, 1fr))` : `minmax(180px, 260px) repeat(${dias.length}, 1.7rem)` }}>
          <div className="gantt-cab" />
          {dias.map(d => (
            <div key={d} className={'gantt-cab' + (d === hoyDia ? ' hoy' : '')} title={fechaCorta(d)}>
              {nombreDia(d).slice(0, 2)}<br />{d.slice(8)}
            </div>
          ))}
          {visibles.map(t => {
            const grupo = agrupar === 'ot' ? otDe(t) : agrupar === 'persona' ? persona(t) : ''
            const cabecera = agrupar && grupo !== grupoAnterior
            grupoAnterior = grupo
            const [ini, fin] = rango(t)
            const planificados = new Set(arr?.id === t.id ? [] : t.dias_planificados)
            return (
              <FilaGantt key={t.id} cabecera={cabecera ? grupo : ''} columnas={dias.length + 1}>
                <div className="gantt-nombre" onClick={() => abrir?.(t)} title={t.titulo}>
                  {agrupar !== 'ot' && <span className="muted">{t.ordenes_trabajo?.numero ?? ''} </span>}{t.item != null && agrupar === 'ot' && <span className="muted">{t.item}. </span>}{t.titulo}
                  {tv && <span className="muted"> · {persona(t)}</span>}
                </div>
                {dias.map(d => {
                  const finde = [0, 6].includes(new Date(d + 'T12:00:00Z').getUTCDay())
                  const to = !!ini && !!fin && d >= ini && d <= fin && (planificados.size === 0 || planificados.has(d))
                  const rt = !!t.presupuesto_inicio && !!t.presupuesto_fin && d >= t.presupuesto_inicio && d <= t.presupuesto_fin
                  const esFin = d === fin
                  return (
                    <div key={d} className={'gantt-celda' + (finde ? ' finde' : '') + (d === hoyDia ? ' hoy' : '')}>
                      {to && <div className={'gantt-barra ' + t.estado + (mover && t.estado !== 'Terminada' ? ' movible' : '') + (arr?.id === t.id ? ' arrastrando' : '')}
                        title={`${t.titulo}\nTO ${fechaCorta(ini)} → ${fechaCorta(fin)}${mover ? '\nArrastrá para mover; desde el borde derecho, para cambiar el fin' : ''}`}
                        onPointerDown={e => empezar(e, t, d)}
                        onClick={() => { if (!movido.current) abrir?.(t) }}>
                        {esFin && mover && <span className="gantt-asa" />}
                      </div>}
                      {rt && <div className="gantt-barra rt" />}
                    </div>
                  )
                })}
              </FilaGantt>
            )
          })}
        </div>
        {visibles.length === 0 && <p className="muted">No hay tareas programadas en estas semanas.</p>}
      </div>
      {!tv && <p className="muted chico">Barra: fechas TO (vigentes). Línea dorada: RT, la programación original.
        {mover && ' Arrastrá una barra para moverla o su borde derecho para alargarla: se pide el motivo al soltar.'}</p>}
    </div>
  )
}

function FilaGantt({ cabecera, columnas, children }: { cabecera: string; columnas: number; children: ReactNode }) {
  return (
    <>
      {cabecera && <div className="gantt-grupo" style={{ gridColumn: `1 / span ${columnas}` }}>{cabecera}</div>}
      {children}
    </>
  )
}
