import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { OrdenTrabajo, Persona, Tarea } from '../lib/tipos'
import { ESTADOS } from '../lib/tipos'
import { csv, descargar, fechaCorta, hoy, mensajeError, ordenarPorOt } from '../lib/util'
import { Aviso, Cargando, ChipMateriales, Estado, Progreso } from '../componentes/comunes'
import EditorTarea, { Reprogramar, TickHecha } from '../componentes/EditorTarea'
import { usePerfil } from '../lib/sesion'
import Gantt from '../componentes/Gantt'

type Fila = Tarea & { ordenes_trabajo: { numero: string; matricula: string | null } | null }

export default function Oficina() {
  const yo = usePerfil()
  const [reprog, setReprog] = useState<{ t: Fila; inicio: string; fin: string } | null>(null)
  const [tareas, setTareas] = useState<Fila[] | null>(null)
  const [personas, setPersonas] = useState<Persona[]>([])
  const [ots, setOts] = useState<OrdenTrabajo[]>([])
  const [error, setError] = useState('')
  const [vista, setVista] = useState<'tabla' | 'gantt'>('tabla')
  const [editando, setEditando] = useState<Fila | 'nueva' | null>(null)
  const [filtro, setFiltro] = useState({ texto: '', estado: '', ot: '', persona: '', terminadas: false })

  const cargar = useCallback(async () => {
    const [t, p, o] = await Promise.all([
      supabase.from('tareas').select('*, ordenes_trabajo(numero, matricula), tarea_ayudantes(persona_id), materiales!materiales_tarea_id_fkey(estado)').order('programado_inicio', { nullsFirst: false }),
      supabase.from('personas').select('*').order('nombre'),
      supabase.from('ordenes_trabajo').select('*').order('creado_en', { ascending: false }),
    ])
    const err = t.error ?? p.error ?? o.error
    if (err) return setError(mensajeError(err))
    setError('')
    setTareas(t.data as Fila[]); setPersonas(p.data as Persona[]); setOts(o.data as OrdenTrabajo[])
  }, [])
  useEffect(() => { cargar() }, [cargar])

  const nombre = useMemo(() => new Map(personas.map(p => [p.id, p.nombre])), [personas])
  const responsable = (t: Tarea) => (t.responsable_id && nombre.get(t.responsable_id)) || t.responsable_texto || '—'

  const filtradas = useMemo(() => ordenarPorOt((tareas ?? []).filter(t => {
    if (!filtro.terminadas && t.estado === 'Terminada') return false
    if (filtro.estado && t.estado !== filtro.estado) return false
    if (filtro.ot && t.ot_id !== filtro.ot) return false
    if (filtro.persona && t.responsable_id !== filtro.persona && !t.tarea_ayudantes?.some(a => a.persona_id === filtro.persona)) return false
    if (filtro.texto) {
      const q = filtro.texto.toLowerCase()
      const texto = [t.titulo, t.codigo, t.descripcion, t.ordenes_trabajo?.numero, t.ordenes_trabajo?.matricula, responsable(t)].join(' ').toLowerCase()
      if (!texto.includes(q)) return false
    }
    return true
  })), [tareas, filtro, nombre])

  function exportar() {
    descargar(`tareas-${hoy()}.csv`, csv([
      ['OT', 'Matrícula', 'Código', 'Tarea', 'Responsable', 'Estado', 'Avance', 'Inicio TO', 'Fin TO', 'Inicio RT', 'Fin RT', 'Motivo bloqueo'],
      ...filtradas.map(t => [t.ordenes_trabajo?.numero, t.ordenes_trabajo?.matricula, t.codigo, t.titulo, responsable(t), t.estado, t.avance,
        t.programado_inicio, t.programado_fin, t.presupuesto_inicio, t.presupuesto_fin, t.motivo_bloqueo]),
    ]))
  }

  if (!tareas) return error ? <Aviso>{error}</Aviso> : <Cargando />
  const columnas = yo.oficina ? 8 : 7
  const atrasada = (t: Tarea) => t.estado !== 'Terminada' && !!t.programado_fin && t.programado_fin < hoy()

  return (
    <>
      <div className="fila" style={{ marginBottom: '.75rem' }}>
        <h1 className="espacio" style={{ margin: 0 }}>Programación</h1>
        <button onClick={() => setVista(vista === 'tabla' ? 'gantt' : 'tabla')}>{vista === 'tabla' ? 'Ver Gantt' : 'Ver tabla'}</button>
        <button onClick={exportar}>CSV</button>
        <button onClick={cargar}>Actualizar</button>
        {yo.oficina && <button className="primario" onClick={() => setEditando('nueva')}>Nueva tarea</button>}
      </div>
      <Aviso>{error}</Aviso>

      <div className="panel fila">
        <input placeholder="Buscar…" value={filtro.texto} onChange={e => setFiltro({ ...filtro, texto: e.target.value })} aria-label="Buscar" />
        <select value={filtro.ot} onChange={e => setFiltro({ ...filtro, ot: e.target.value })} aria-label="OT">
          <option value="">Todas las OT</option>
          {ots.map(o => <option key={o.id} value={o.id}>{o.numero}{o.matricula ? ' · ' + o.matricula : ''}</option>)}
        </select>
        <select value={filtro.estado} onChange={e => setFiltro({ ...filtro, estado: e.target.value })} aria-label="Estado">
          <option value="">Todos los estados</option>
          {ESTADOS.map(e => <option key={e}>{e}</option>)}
        </select>
        <select value={filtro.persona} onChange={e => setFiltro({ ...filtro, persona: e.target.value })} aria-label="Persona">
          <option value="">Todas las personas</option>
          {personas.filter(p => p.puede_trabajo).map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>
        <label className="check"><input type="checkbox" checked={filtro.terminadas} onChange={e => setFiltro({ ...filtro, terminadas: e.target.checked })} />Mostrar terminadas</label>
        <span className="muted chico">{filtradas.length} tareas</span>
      </div>

      {vista === 'gantt' ? <Gantt tareas={filtradas} abrir={t => setEditando(t as Fila)} nombres={nombre}
        mover={yo.oficina ? (t, inicio, fin) => setReprog({ t: t as Fila, inicio, fin }) : undefined} /> : (
        <div className="panel tabla">
          <table>
            <thead><tr>{yo.oficina && <th title="Marcar como hecha">✓</th>}<th>#</th><th>Tarea</th><th>Responsable</th><th>Estado</th><th title="Horas hombre: RT / Of. Técnica">MH RT / OfT</th><th>TO</th><th>RT</th></tr></thead>
            <tbody>
              {filtradas.map((t, i) => {
                const ot = t.ordenes_trabajo?.numero ?? ''
                const corte = i === 0 || ot !== (filtradas[i - 1].ordenes_trabajo?.numero ?? '')
                const cuantas = corte ? filtradas.filter(x => (x.ordenes_trabajo?.numero ?? '') === ot).length : 0
                return (<Fragment key={t.id}>
                {corte && <tr className="corte-ot"><td colSpan={columnas}>
                  <strong>{ot ? 'OT ' + ot : 'Sin OT'}</strong>{t.ordenes_trabajo?.matricula && <> · {t.ordenes_trabajo.matricula}</>}
                  <span className="muted chico"> · {cuantas} {cuantas === 1 ? 'tarea' : 'tareas'}</span></td></tr>}
                <tr className="clic" onClick={() => setEditando(t)}>
                  {yo.oficina && <td><TickHecha tarea={t} hecho={cargar} error={setError} /></td>}
                  <td className="muted">{t.item ?? ''}</td>
                  <td>{t.titulo} <ChipMateriales materiales={t.materiales} />{t.codigo && <div className="muted chico">{t.codigo}</div>}
                    {t.motivo_bloqueo && <div className="chico" style={{ color: 'var(--red)' }}>{t.motivo_bloqueo}</div>}</td>
                  <td>{responsable(t)}{!!t.tarea_ayudantes?.length && <div className="muted chico">+{t.tarea_ayudantes.length} ayudante(s)</div>}</td>
                  <td><Estado estado={t.estado} /><Progreso avance={t.avance} estado={t.estado} /></td>
                  <td className="chico">{t.mh_rt ?? '—'} / {t.mh_oficina ?? '—'}{t.inspeccionado_en && <div style={{ color: 'var(--green)' }}>Insp. ✓</div>}</td>
                  <td style={atrasada(t) ? { color: 'var(--gold)' } : undefined}>{fechaCorta(t.programado_inicio)} → {fechaCorta(t.programado_fin)}</td>
                  <td className="muted">{fechaCorta(t.presupuesto_inicio)} → {fechaCorta(t.presupuesto_fin)}</td>
                </tr>
                </Fragment>)
              })}
              {filtradas.length === 0 && <tr><td colSpan={columnas} className="muted">No hay tareas con estos filtros.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {reprog && <Reprogramar tarea={reprog.t} inicio={reprog.inicio} fin={reprog.fin}
        cerrar={() => setReprog(null)} guardado={() => { setReprog(null); cargar() }} />}
      {editando && (
        <EditorTarea
          tarea={editando === 'nueva' ? null : editando}
          tareas={tareas} personas={personas} ots={ots}
          cerrar={() => setEditando(null)}
          guardado={() => { setEditando(null); cargar() }}
        />
      )}
    </>
  )
}
