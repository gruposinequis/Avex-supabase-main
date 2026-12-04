import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Tarea } from '../lib/tipos'
import { mensajeError } from '../lib/util'
import { Aviso, Cargando, Dialogo } from '../componentes/comunes'

type Fila = Tarea & { ordenes_trabajo: { numero: string; matricula: string | null } | null; personas: { nombre: string } | null }

export default function Inspeccion() {
  const [tareas, setTareas] = useState<Fila[] | null>(null)
  const [hechas, setHechas] = useState(false)
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')
  const [firmando, setFirmando] = useState<Fila | null>(null)
  const [obs, setObs] = useState('')

  const cargar = useCallback(async () => {
    let q = supabase.from('tareas').select('*, ordenes_trabajo(numero, matricula), personas!tareas_responsable_id_fkey(nombre)')
      .eq('estado', 'Terminada').order('fin_real', { ascending: false, nullsFirst: false }).limit(200)
    q = hechas ? q.not('inspeccionado_en', 'is', null) : q.is('inspeccionado_en', null)
    const { data, error } = await q
    if (error) return setError(mensajeError(error))
    setTareas(data as unknown as Fila[])
  }, [hechas])
  useEffect(() => { cargar() }, [cargar])

  async function firmar() {
    if (!firmando) return
    const { error } = await supabase.rpc('inspeccionar_tarea', { p_tarea: firmando.id, p_version: firmando.version, p_observacion: obs.trim() || null })
    if (error) return setError(mensajeError(error))
    setOk('Inspección registrada: ' + firmando.titulo)
    setFirmando(null); setObs('')
    cargar()
  }

  if (!tareas) return error ? <Aviso>{error}</Aviso> : <Cargando />
  return (
    <>
      <div className="fila" style={{ marginBottom: '.75rem' }}>
        <h1 className="espacio" style={{ margin: 0 }}>Inspección</h1>
        <label className="check"><input type="checkbox" checked={hechas} onChange={e => setHechas(e.target.checked)} />Ver ya inspeccionadas</label>
      </div>
      <Aviso>{error}</Aviso>
      <Aviso tipo="ok">{ok}</Aviso>
      <div className="panel tabla">
        <table>
          <thead><tr><th>OT</th><th>Tarea</th><th>Mecánico</th><th>Terminada</th><th /></tr></thead>
          <tbody>
            {tareas.map(t => (
              <tr key={t.id}>
                <td>{t.ordenes_trabajo?.numero ?? '—'}<div className="muted chico">{t.ordenes_trabajo?.matricula}</div></td>
                <td>{t.titulo}{t.referencia && <div className="muted chico">{t.referencia}</div>}
                  {t.observacion_inspeccion && <div className="chico">Obs.: {t.observacion_inspeccion}</div>}</td>
                <td>{t.personas?.nombre ?? t.responsable_texto ?? '—'}</td>
                <td className="chico">{t.fin_real ? new Date(t.fin_real).toLocaleString('es-AR') : '—'}</td>
                <td>{hechas
                  ? <span className="chico" style={{ color: 'var(--green)' }}>✓ {t.inspeccionado_en && new Date(t.inspeccionado_en).toLocaleDateString('es-AR')}</span>
                  : <button className="primario" onClick={() => setFirmando(t)}>Inspeccionar</button>}</td>
              </tr>
            ))}
            {tareas.length === 0 && <tr><td colSpan={5} className="muted">{hechas ? 'Todavía no hay inspecciones.' : 'No hay tareas terminadas esperando inspección.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {firmando && (
        <Dialogo chico titulo="Firmar inspección" cerrar={() => setFirmando(null)}>
          <p><strong>{firmando.titulo}</strong><br /><span className="muted">{firmando.ordenes_trabajo?.numero} · {firmando.ordenes_trabajo?.matricula}</span></p>
          <label>Observación (opcional)<textarea value={obs} onChange={e => setObs(e.target.value)} /></label>
          <p className="muted chico">Queda registrado con tu nombre, fecha y hora. La firma en papel del paquete sigue siendo necesaria.</p>
          <div className="fila fin"><button onClick={() => setFirmando(null)}>Cancelar</button><button className="primario" onClick={firmar}>Firmar inspección</button></div>
        </Dialogo>
      )}
    </>
  )
}
