import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { usePerfil } from '../lib/sesion'
import type { Aeronave, Cliente, Componente, Material, OrdenTrabajo, OtComponente, Persona, Taller, Tarea } from '../lib/tipos'
import { horasDecimales, mensajeError } from '../lib/util'
import { Aviso, Cargando, ChipMateriales, Estado, Progreso } from '../componentes/comunes'
import EditorTarea, { TickHecha } from '../componentes/EditorTarea'
import TablaMateriales from '../componentes/TablaMateriales'

type Datos = {
  ot: OrdenTrabajo; nave: Aeronave | null; cliente: Cliente | null; comps: Componente[]; otComps: OtComponente[]
  tareas: Tarea[]; personas: Persona[]; ots: OrdenTrabajo[]; talleres: Taller[]; mh: Map<string, number>; materiales: Material[]
}

export default function DetalleOt() {
  const { id } = useParams()
  const yo = usePerfil()
  const [d, setD] = useState<Datos | null>(null)
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')
  const [editando, setEditando] = useState<Tarea | 'nueva' | 'tercero' | null>(null)
  const [form, setForm] = useState<Partial<OrdenTrabajo>>({})
  const [horasComp, setHorasComp] = useState<Record<string, Partial<OtComponente>>>({})

  const cargar = useCallback(async () => {
    const o = await supabase.from('ordenes_trabajo').select('*').eq('id', id!).maybeSingle()
    if (o.error || !o.data) return setError(o.error ? mensajeError(o.error) : 'No existe esa OT.')
    const ot = o.data as OrdenTrabajo
    const [nave, cli, comps, otc, tareas, personas, ots, talleres, mats] = await Promise.all([
      ot.matricula ? supabase.from('aeronaves').select('*').eq('matricula', ot.matricula).maybeSingle() : Promise.resolve({ data: null, error: null }),
      ot.cliente_id ? supabase.from('clientes').select('*').eq('id', ot.cliente_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
      ot.matricula ? supabase.from('componentes').select('*').eq('matricula', ot.matricula).order('clase').order('posicion') : Promise.resolve({ data: [], error: null }),
      supabase.from('ot_componentes').select('*').eq('ot_id', ot.id),
      supabase.from('tareas').select('*, tarea_ayudantes(persona_id), materiales!materiales_tarea_id_fkey(estado)').eq('ot_id', ot.id).order('item', { nullsFirst: false }).order('programado_inicio'),
      supabase.from('personas').select('*').order('nombre'),
      supabase.from('ordenes_trabajo').select('*').order('creado_en', { ascending: false }),
      supabase.from('talleres_terceros').select('*'),
      supabase.from('materiales').select('*').eq('ot_id', ot.id).order('solicitado_en'),
    ])
    const err = [nave, cli, comps, otc, tareas, personas, ots, talleres, mats].map(r => r.error).find(Boolean)
    if (err) return setError(mensajeError(err))
    const lista = tareas.data as Tarea[]
    const h = lista.length ? await supabase.from('horas_tarea').select('*').in('tarea_id', lista.map(t => t.id)) : { data: [] }
    setD({
      ot, nave: nave.data as Aeronave | null, cliente: cli.data as Cliente | null, comps: comps.data as Componente[],
      otComps: otc.data as OtComponente[], tareas: lista, personas: personas.data as Persona[], ots: ots.data as OrdenTrabajo[],
      talleres: talleres.data as Taller[], materiales: mats.data as Material[],
      mh: new Map(((h.data ?? []) as { tarea_id: string; mh_real: number }[]).map(x => [x.tarea_id, Number(x.mh_real)])),
    })
    setForm(ot)
    setHorasComp(Object.fromEntries((otc.data as OtComponente[]).map(x => [x.componente_id, x])))
    setError('')
  }, [id])
  useEffect(() => { cargar() }, [cargar])

  const nombre = useMemo(() => new Map((d?.personas ?? []).map(p => [p.id, p.nombre])), [d])
  if (!d) return error ? <Aviso>{error}</Aviso> : <Cargando />
  const { ot, nave, cliente } = d

  async function guardarDatos() {
    setError(''); setOk('')
    const n = (v: unknown) => v === '' || v == null ? null : Number(v)
    const { error } = await supabase.from('ordenes_trabajo').update({
      fecha_entrada: form.fecha_entrada || null, fecha_salida_estimada: form.fecha_salida_estimada || null,
      fecha_salida: form.fecha_salida || null, horas_totales: n(form.horas_totales), ciclos_totales: n(form.ciclos_totales),
      intervalo_plan: form.intervalo_plan?.trim() || null, descripcion: form.descripcion ?? '',
      mecanico_id: form.mecanico_id || null, inspector_id: form.inspector_id || null, oficina_id: form.oficina_id || null,
    }).eq('id', ot.id)
    if (error) return setError(mensajeError(error))
    const filas = d!.comps.map(c => ({ ot_id: ot.id, componente_id: c.id, horas_totales: n(horasComp[c.id]?.horas_totales),
      ciclos_totales: n(horasComp[c.id]?.ciclos_totales), desde_overhaul: horasComp[c.id]?.desde_overhaul?.trim() || null }))
    if (filas.length) {
      const r = await supabase.from('ot_componentes').upsert(filas)
      if (r.error) return setError(mensajeError(r.error))
    }
    setOk('Datos de la OT guardados.')
    cargar()
  }

  const propias = d.tareas.filter(t => !t.terceros)
  const terceros = d.tareas.filter(t => t.terceros)
  const suma = (k: 'mh_rt' | 'mh_oficina') => propias.reduce((s, t) => s + Number(t[k] ?? 0), 0)
  const real = propias.reduce((s, t) => s + (d.mh.get(t.id) ?? 0), 0)
  const resp = (t: Tarea) => (t.responsable_id && nombre.get(t.responsable_id)) || t.responsable_texto || '—'
  const editable = yo.oficina
  const sel = (k: 'mecanico_id' | 'inspector_id' | 'oficina_id', etiqueta: string, filtro: (p: Persona) => boolean) => (
    <label>{etiqueta}
      <select value={form[k] ?? ''} disabled={!editable} onChange={e => setForm({ ...form, [k]: e.target.value || null })}>
        <option value="">—</option>
        {d!.personas.filter(p => p.activo && (filtro(p) || p.id === form[k])).map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
      </select></label>)

  return (
    <>
      <div className="fila" style={{ marginBottom: '.75rem' }}>
        <Link to="/ot">← OT</Link>
        <h1 className="espacio" style={{ margin: 0 }}>OT {ot.numero} {ot.matricula && <span className="muted">· {ot.matricula}</span>}</h1>
        <span className="chip">{ot.estado}</span>
        {ot.tipo === 'cliente' && <Link className="boton" to={`/ot/${ot.id}/imprimir`}>Imprimir paquete (PDF)</Link>}
      </div>
      <Aviso>{error}</Aviso>
      <Aviso tipo="ok">{ok}</Aviso>

      {ot.tipo === 'cliente' && (
        <section className="panel">
          <h2>Aeronave y cliente</h2>
          <p className="chico">
            {nave ? <>{[nave.marca, nave.modelo].filter(Boolean).join(' ') || 'Sin ficha técnica'} · S/N {nave.numero_serie ?? '—'} · Cert. tipo {nave.cert_tipo ?? '—'}</> : '—'}
            {' · '}<strong>{cliente?.nombre}</strong>{cliente?.responsable && <> · Responsable: {cliente.responsable}</>}
          </p>
          {nave && !nave.marca && <Aviso tipo="atencion">Falta la ficha técnica de {nave.matricula}. Completala en <Link to="/aeronaves">Aeronaves</Link> para que salga en el PDF.</Aviso>}
        </section>
      )}

      <section className="panel">
        <h2>Datos de la orden</h2>
        <div className="campos">
          <label>Fecha de entrada<input type="date" value={form.fecha_entrada ?? ''} disabled={!editable} onChange={e => setForm({ ...form, fecha_entrada: e.target.value })} /></label>
          <label>Salida estimada<input type="date" value={form.fecha_salida_estimada ?? ''} disabled={!editable} onChange={e => setForm({ ...form, fecha_salida_estimada: e.target.value })} /></label>
          <label>Salida real<input type="date" value={form.fecha_salida ?? ''} disabled={!editable} onChange={e => setForm({ ...form, fecha_salida: e.target.value })} /></label>
          {ot.tipo === 'cliente' && <>
            <label>Horas totales célula (TT)<input type="number" step={0.1} min={0} value={form.horas_totales ?? ''} disabled={!editable} onChange={e => setForm({ ...form, horas_totales: e.target.value as unknown as number })} /></label>
            <label>Ciclos totales célula<input type="number" min={0} value={form.ciclos_totales ?? ''} disabled={!editable} onChange={e => setForm({ ...form, ciclos_totales: e.target.value as unknown as number })} /></label>
          </>}
          {sel('mecanico_id', 'Mecánico', p => p.puede_trabajo)}
          {sel('inspector_id', 'Inspector', p => p.es_inspector)}
          {sel('oficina_id', 'Oficina técnica', p => p.puede_oficina)}
          <label className="ancho">Intervalo del plan de mantenimiento<input value={form.intervalo_plan ?? ''} disabled={!editable} onChange={e => setForm({ ...form, intervalo_plan: e.target.value })} /></label>
          <label className="ancho">Descripción<textarea value={form.descripcion ?? ''} disabled={!editable} onChange={e => setForm({ ...form, descripcion: e.target.value })} /></label>
        </div>
        {d.comps.length > 0 && (
          <div className="tabla" style={{ marginTop: '.75rem' }}>
            <table>
              <thead><tr><th>Componente</th><th>S/N</th><th>Horas totales</th><th>Ciclos</th><th>SMOH</th></tr></thead>
              <tbody>
                {d.comps.map(c => (
                  <tr key={c.id}>
                    <td>{c.clase === 'motor' ? 'Motor' : 'Hélice'} #{c.posicion} <span className="muted chico">{c.modelo}</span></td>
                    <td>{c.numero_serie ?? '—'}</td>
                    {(['horas_totales', 'ciclos_totales', 'desde_overhaul'] as const).map(k => (
                      <td key={k}><input size={8} value={(horasComp[c.id]?.[k] as string | number | null) ?? ''} disabled={!editable}
                        type={k === 'desde_overhaul' ? 'text' : 'number'} step={k === 'horas_totales' ? 0.1 : 1}
                        onChange={e => setHorasComp({ ...horasComp, [c.id]: { ...horasComp[c.id], [k]: e.target.value } })} /></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {editable && <div className="fila fin" style={{ marginTop: '.75rem' }}><button className="primario" onClick={guardarDatos}>Guardar datos</button></div>}
      </section>

      <section className="panel">
        <div className="fila"><h2 className="espacio">Tareas (WO-01B)</h2>
          {editable && <button className="primario" onClick={() => setEditando('nueva')}>+ Tarea</button>}</div>
        <div className="tabla">
          <table>
            <thead><tr>{editable && <th title="Marcar como hecha">✓</th>}<th>#</th><th>Tarea</th><th>Responsable</th><th>Estado</th>
              <th title="Estimación del RT">MH RT</th><th title="Estimación de Oficina Técnica">MH OfT</th><th title="Medido con el reloj">MH real</th><th>Insp.</th></tr></thead>
            <tbody>
              {propias.map(t => {
                const r = d.mh.get(t.id) ?? 0
                const est = Number(t.mh_oficina ?? t.mh_rt ?? 0)
                return (
                  <tr key={t.id} className="clic" onClick={() => setEditando(t)}>
                    {editable && <td><TickHecha tarea={t} hecho={cargar} error={setError} /></td>}
                    <td>{t.item ?? '—'}</td>
                    <td>{t.titulo} <ChipMateriales materiales={t.materiales} />{t.referencia && <div className="muted chico">{t.referencia}</div>}</td>
                    <td>{resp(t)}</td><td><Estado estado={t.estado} /><Progreso avance={t.avance} estado={t.estado} /></td>
                    <td>{t.mh_rt ?? '—'}</td><td>{t.mh_oficina ?? '—'}</td>
                    <td style={est && r > est * 1.2 ? { color: 'var(--gold)' } : undefined}>{r ? horasDecimales(r) : '—'}</td>
                    <td>{t.inspeccionado_en ? <span style={{ color: 'var(--green)' }} title={nombre.get(t.inspeccionado_por ?? '')}>✓</span> : '—'}</td>
                  </tr>
                )
              })}
              {propias.length === 0 && <tr><td colSpan={editable ? 9 : 8} className="muted">Sin tareas todavía.</td></tr>}
            </tbody>
            {propias.length > 0 && <tfoot><tr><th colSpan={editable ? 5 : 4}>Total</th><th>{horasDecimales(suma('mh_rt'))}</th><th>{horasDecimales(suma('mh_oficina'))}</th><th>{horasDecimales(real)}</th><th /></tr></tfoot>}
          </table>
        </div>
        <p className="muted chico">MH real en dorado: supera en más de 20 % la estimación de Oficina Técnica (o la del RT si no hay).</p>
      </section>

      <section className="panel">
        <div className="fila"><h2 className="espacio">Trabajos de terceros (WO-01C)</h2>
          {editable && <button onClick={() => setEditando('tercero')}>+ Trabajo de terceros</button>}</div>
        <div className="tabla">
          <table>
            <thead><tr><th>#</th><th>Trabajo</th><th>Taller</th><th>Código</th><th>Estado</th></tr></thead>
            <tbody>
              {terceros.map(t => {
                const tal = d.talleres.find(x => x.id === t.taller_tercero_id)
                return (
                  <tr key={t.id} className="clic" onClick={() => setEditando(t)}>
                    <td>{t.item ?? '—'}</td><td>{t.titulo}</td><td>{tal?.nombre ?? '—'}</td><td>{tal?.codigo_anac ?? '—'}</td><td><Estado estado={t.estado} /></td>
                  </tr>
                )
              })}
              {terceros.length === 0 && <tr><td colSpan={5} className="muted">Sin trabajos tercerizados.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <h2>Materiales</h2>
        <TablaMateriales materiales={d.materiales} tareas={d.tareas} otId={ot.id} cambiado={cargar} />
      </section>

      {editando && (
        <EditorTarea tarea={typeof editando === 'string' ? null : editando} tareas={d.tareas} personas={d.personas} ots={d.ots}
          otInicial={ot.id} tercerosInicial={editando === 'tercero'}
          cerrar={() => setEditando(null)} guardado={() => { setEditando(null); cargar() }} />
      )}
    </>
  )
}
