import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { HoraDiaria } from '../lib/tipos'
import { csv, descargar, fechaCorta, hoy, horasDecimales, lunes, mensajeError, nombreDia, sumarDias } from '../lib/util'
import { Aviso, Cargando } from '../componentes/comunes'

type Resumen = { persona_id: string; nombre: string; dia: string; presencia: number; break: number; tareas: number }

export default function Tiempos() {
  const [desde, setDesde] = useState(() => lunes(hoy()))
  const [hasta, setHasta] = useState(() => sumarDias(lunes(hoy()), 6))
  const [filas, setFilas] = useState<HoraDiaria[] | null>(null)
  const [error, setError] = useState('')
  const [persona, setPersona] = useState('')
  const [detalle, setDetalle] = useState(false)

  useEffect(() => {
    setFilas(null)
    supabase.from('horas_diarias').select('*').gte('dia', desde).lte('dia', hasta).order('dia').order('nombre')
      .then(({ data, error }) => { if (error) setError(mensajeError(error)); else { setError(''); setFilas(data as HoraDiaria[]) } })
  }, [desde, hasta])

  const personas = useMemo(() => [...new Map((filas ?? []).map(f => [f.persona_id, f.nombre])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [filas])
  const elegidas = (filas ?? []).filter(f => !persona || f.persona_id === persona)

  const resumen = useMemo(() => {
    const m = new Map<string, Resumen>()
    for (const f of elegidas) {
      const k = f.persona_id + f.dia
      const r = m.get(k) ?? { persona_id: f.persona_id, nombre: f.nombre, dia: f.dia, presencia: 0, break: 0, tareas: 0 }
      if (f.tipo === 'PRESENCIA') r.presencia += Number(f.horas)
      else if (f.tipo === 'BREAK') r.break += Number(f.horas)
      else r.tareas += Number(f.horas)
      m.set(k, r)
    }
    return [...m.values()].sort((a, b) => a.dia.localeCompare(b.dia) || a.nombre.localeCompare(b.nombre))
  }, [elegidas])

  const porTarea = elegidas.filter(f => f.tipo === 'TAREA')
  const total = (k: 'presencia' | 'break' | 'tareas') => resumen.reduce((s, r) => s + r[k], 0)

  function exportar() {
    descargar(`horas-${desde}-a-${hasta}.csv`, csv(detalle
      ? [['Día', 'Persona', 'OT', 'Matrícula', 'Tarea', 'Horas'],
        ...porTarea.map(f => [f.dia, f.nombre, f.ot, f.matricula, f.tarea_titulo, horasDecimales(Number(f.horas))])]
      : [['Día', 'Persona', 'Presencia', 'Break', 'En tareas'],
        ...resumen.map(r => [r.dia, r.nombre, horasDecimales(r.presencia), horasDecimales(r.break), horasDecimales(r.tareas)])]))
  }

  function semana(n: number) { setDesde(sumarDias(desde, 7 * n)); setHasta(sumarDias(hasta, 7 * n)) }

  return (
    <>
      <div className="fila" style={{ marginBottom: '.75rem' }}>
        <h1 className="espacio" style={{ margin: 0 }}>Tiempos</h1>
        <button onClick={exportar} disabled={!filas}>CSV</button>
      </div>
      <Aviso>{error}</Aviso>
      <div className="panel fila">
        <button onClick={() => semana(-1)}>←</button>
        <label>Desde<input type="date" value={desde} onChange={e => setDesde(e.target.value)} /></label>
        <label>Hasta<input type="date" value={hasta} onChange={e => setHasta(e.target.value)} /></label>
        <button onClick={() => semana(1)}>→</button>
        <select value={persona} onChange={e => setPersona(e.target.value)} aria-label="Persona">
          <option value="">Todas las personas</option>
          {personas.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
        </select>
        <label className="check"><input type="checkbox" checked={detalle} onChange={e => setDetalle(e.target.checked)} />Detalle por tarea</label>
      </div>
      {!filas ? <Cargando /> : (
        <div className="panel tabla">
          {detalle ? (
            <table>
              <thead><tr><th>Día</th><th>Persona</th><th>OT</th><th>Tarea</th><th>Horas</th></tr></thead>
              <tbody>
                {porTarea.map((f, i) => (
                  <tr key={i}><td>{nombreDia(f.dia)} {fechaCorta(f.dia)}</td><td>{f.nombre}</td>
                    <td>{f.ot ?? '—'} <span className="muted chico">{f.matricula}</span></td><td>{f.tarea_titulo}</td>
                    <td>{horasDecimales(Number(f.horas))}</td></tr>
                ))}
                {porTarea.length === 0 && <tr><td colSpan={5} className="muted">Sin horas en tareas en este período.</td></tr>}
              </tbody>
            </table>
          ) : (
            <table>
              <thead><tr><th>Día</th><th>Persona</th><th>Presencia</th><th>Break</th><th>En tareas</th><th>Sin asignar</th></tr></thead>
              <tbody>
                {resumen.map(r => (
                  <tr key={r.persona_id + r.dia}><td>{nombreDia(r.dia)} {fechaCorta(r.dia)}</td><td>{r.nombre}</td>
                    <td>{horasDecimales(r.presencia)}</td><td>{horasDecimales(r.break)}</td><td>{horasDecimales(r.tareas)}</td>
                    <td className="muted">{horasDecimales(Math.max(0, r.presencia - r.tareas))}</td></tr>
                ))}
                {resumen.length === 0 && <tr><td colSpan={6} className="muted">Sin registros en este período.</td></tr>}
              </tbody>
              {resumen.length > 0 && <tfoot><tr><th colSpan={2}>Total</th><th>{horasDecimales(total('presencia'))}</th>
                <th>{horasDecimales(total('break'))}</th><th>{horasDecimales(total('tareas'))}</th><th /></tr></tfoot>}
            </table>
          )}
        </div>
      )}
      <p className="muted chico">Horas en decimal (1,50 = 1 h 30 min). Las tareas pueden superponerse: hasta dos a la vez por persona.</p>
    </>
  )
}
