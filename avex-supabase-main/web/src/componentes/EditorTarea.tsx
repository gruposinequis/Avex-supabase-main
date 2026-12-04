import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { usePerfil } from '../lib/sesion'
import type { EstadoTarea, OrdenTrabajo, Persona, Taller, Tarea } from '../lib/tipos'
import { fechaCorta, hora, hoy, mensajeError, nuevaSolicitud } from '../lib/util'
import { Aviso, Dialogo, Estado, Qr } from './comunes'

type Props = {
  tarea: Tarea | null          // null = nueva
  tareas: Tarea[]
  personas: Persona[]
  ots: OrdenTrabajo[]
  cerrar: () => void
  guardado: () => void
  otInicial?: string            // al crear desde el detalle de una OT
  tercerosInicial?: boolean
}

const vacia = (): Partial<Tarea> => ({
  titulo: '', descripcion: '', codigo: '', ot_id: null, responsable_id: null, estado: 'Programada',
  motivo_bloqueo: null, avance: 0, depende_de: null, terceros: false,
  presupuesto_inicio: hoy(), presupuesto_inicio_hora: '08:00', presupuesto_fin: hoy(), presupuesto_fin_hora: '17:00',
})

export default function EditorTarea({ tarea, tareas, personas, ots, cerrar, guardado, otInicial, tercerosInicial }: Props) {
  const yo = usePerfil()
  const nueva = !tarea
  const [f, setF] = useState<Partial<Tarea>>(() => tarea ? { ...tarea } : {
    ...vacia(), ot_id: otInicial ?? null, terceros: !!tercerosInicial,
    item: otInicial ? Math.max(0, ...tareas.filter(t => t.ot_id === otInicial).map(t => t.item ?? 0)) + 1 : null,
  })
  const [talleres, setTalleres] = useState<Taller[]>([])
  useEffect(() => { supabase.from('talleres_terceros').select('*').order('nombre').then(({ data }) => setTalleres((data ?? []) as Taller[])) }, [])
  const [ayudantes, setAyudantes] = useState<string[]>(() => tarea?.tarea_ayudantes?.map(a => a.persona_id) ?? [])
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [dialogo, setDialogo] = useState<'' | 'reprogramar' | 'qr'>('')
  const [nuevoTaller, setNuevoTaller] = useState({ nombre: '', codigo: '' })
  const puedeRt = yo.rt || yo.admin

  const activos = personas.filter(p => p.activo && p.puede_trabajo)
  const poner = <K extends keyof Tarea>(k: K, v: Tarea[K]) => setF(x => ({ ...x, [k]: v }))

  async function guardar() {
    setError('')
    if (!f.titulo?.trim()) return setError('Escribí el título de la tarea.')
    if (!f.responsable_id) return setError('Elegí el responsable.')
    if (f.estado === 'Bloqueada' && !f.motivo_bloqueo?.trim()) return setError('Indicá el motivo del bloqueo.')
    setOcupado(true)
    let tallerId = f.terceros ? f.taller_tercero_id || null : null
    if (f.terceros && nuevoTaller.nombre.trim()) {
      const { data, error } = await supabase.from('talleres_terceros')
        .insert({ nombre: nuevoTaller.nombre.trim(), codigo_anac: nuevoTaller.codigo.trim() || null }).select('id').single()
      if (error) { setOcupado(false); return setError(mensajeError(error)) }
      tallerId = data.id
    }
    const num = (v: unknown) => v === '' || v == null ? null : Number(v)
    const datos = {
      titulo: f.titulo.trim(), descripcion: f.descripcion ?? '', codigo: f.codigo?.trim() || null,
      ot_id: f.ot_id || null, responsable_id: f.responsable_id, estado: f.estado,
      motivo_bloqueo: f.estado === 'Bloqueada' ? f.motivo_bloqueo?.trim() : null,
      avance: Number(f.avance) || 0, depende_de: f.depende_de || null,
      terceros: !!f.terceros,
      item: num(f.item), referencia: f.referencia?.trim() || null, mh_oficina: num(f.mh_oficina),
      taller_tercero_id: tallerId,
      // El MH del RT sólo lo manda quien puede cambiarlo; si no, la base lo rechazaría.
      ...(puedeRt && (nueva ? f.mh_rt != null : num(f.mh_rt) !== tarea.mh_rt) ? { mh_rt: num(f.mh_rt) } : {}),
    }
    let id = tarea?.id
    if (nueva) {
      const { data, error } = await supabase.from('tareas').insert({
        ...datos,
        presupuesto_inicio: f.presupuesto_inicio, presupuesto_inicio_hora: f.presupuesto_inicio_hora,
        presupuesto_fin: f.presupuesto_fin, presupuesto_fin_hora: f.presupuesto_fin_hora,
      }).select('id').single()
      if (error) { setOcupado(false); return setError(mensajeError(error)) }
      id = data.id
    } else {
      // Se manda la versión leída: si otro la cambió, la base rechaza el guardado.
      const { error } = await supabase.from('tareas').update({ ...datos, version: tarea.version }).eq('id', tarea.id)
      if (error) { setOcupado(false); return setError(mensajeError(error)) }
    }
    const antes = new Set(tarea?.tarea_ayudantes?.map(a => a.persona_id) ?? [])
    const despues = new Set(ayudantes.filter(a => a !== f.responsable_id))
    const agregar = [...despues].filter(a => !antes.has(a)).map(persona_id => ({ tarea_id: id, persona_id }))
    const quitar = [...antes].filter(a => !despues.has(a))
    const r1 = agregar.length ? await supabase.from('tarea_ayudantes').insert(agregar) : { error: null }
    const r2 = quitar.length ? await supabase.from('tarea_ayudantes').delete().eq('tarea_id', id!).in('persona_id', quitar) : { error: null }
    setOcupado(false)
    if (r1.error || r2.error) return setError('La tarea se guardó, pero no los ayudantes: ' + mensajeError(r1.error ?? r2.error))
    guardado()
  }

  async function marcarHecha() {
    if (!tarea || !confirm('¿Marcar "' + tarea.titulo + '" como terminada? Se cierran los relojes abiertos.')) return
    setOcupado(true)
    const { error } = await supabase.rpc('terminar_tarea_oficina', { p_tarea: tarea.id, p_version: tarea.version, p_solicitud: nuevaSolicitud() })
    setOcupado(false)
    if (error) return setError(mensajeError(error))
    guardado()
  }

  async function borrar() {
    if (!tarea || !confirm('¿Borrar "' + tarea.titulo + '"? Esto no se puede deshacer.')) return
    setOcupado(true)
    const { error } = await supabase.from('tareas').delete().eq('id', tarea.id)
    setOcupado(false)
    if (error) return setError(/movimientos/.test(error.message) ? 'La tarea ya tiene horas registradas: no se puede borrar.' : mensajeError(error))
    guardado()
  }

  const posibles = tareas.filter(t => t.id !== tarea?.id && (!f.ot_id || t.ot_id === f.ot_id))
  const terminada = tarea?.estado === 'Terminada'

  return (
    <Dialogo titulo={nueva ? 'Nueva tarea' : 'Tarea'} cerrar={cerrar}>
      <Aviso>{error}</Aviso>
      {tarea?.inspeccionado_en && <Aviso tipo="ok">Inspeccionada por {personas.find(p => p.id === tarea.inspeccionado_por)?.nombre ?? '—'} el {new Date(tarea.inspeccionado_en).toLocaleString('es-AR')}{tarea.observacion_inspeccion ? ': ' + tarea.observacion_inspeccion : ''}</Aviso>}
      {terminada && <Aviso tipo="ok">Tarea terminada{tarea.fin_real ? ' el ' + new Date(tarea.fin_real).toLocaleString('es-AR') : ''}.</Aviso>}
      <div className="campos">
        <label>Ítem<input type="number" min={1} max={999} value={f.item ?? ''} onChange={e => poner('item', e.target.value === '' ? null : Number(e.target.value))} /></label>
        <label className="ancho">Descripción de la tarea (como sale en la WO)
          <input value={f.titulo ?? ''} maxLength={180} onChange={e => poner('titulo', e.target.value)} autoFocus /></label>
        <label>Referencia del manual<input value={f.referencia ?? ''} maxLength={120} placeholder="TASK 25-60-00-210" onChange={e => poner('referencia', e.target.value)} /></label>
        <label>MH estimadas RT
          <input type="number" min={0} step={0.25} value={f.mh_rt ?? ''} disabled={!puedeRt}
            title={puedeRt ? '' : 'La carga el RT'} onChange={e => poner('mh_rt', e.target.value === '' ? null : Number(e.target.value))} /></label>
        <label>MH estimadas Of. Técnica
          <input type="number" min={0} step={0.25} value={f.mh_oficina ?? ''} disabled={!yo.oficina}
            onChange={e => poner('mh_oficina', e.target.value === '' ? null : Number(e.target.value))} /></label>
        <label>OT
          <select value={f.ot_id ?? ''} onChange={e => poner('ot_id', e.target.value || null)}>
            <option value="">— Sin OT —</option>
            {ots.filter(o => o.estado === 'Abierta' || o.id === f.ot_id).map(o =>
              <option key={o.id} value={o.id}>{o.numero}{o.matricula ? ' · ' + o.matricula : ''}</option>)}
          </select></label>
        <label>Código<input value={f.codigo ?? ''} maxLength={64} onChange={e => poner('codigo', e.target.value)} /></label>
        <label>Responsable
          <select value={f.responsable_id ?? ''} onChange={e => poner('responsable_id', e.target.value || null)}>
            <option value="">— Elegir —</option>
            {activos.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            {f.responsable_id && !activos.some(p => p.id === f.responsable_id) &&
              <option value={f.responsable_id}>{personas.find(p => p.id === f.responsable_id)?.nombre ?? '(inactivo)'}</option>}
          </select>
          {tarea?.responsable_texto && !f.responsable_id && <span className="chico">Antes: {tarea.responsable_texto}</span>}
        </label>
        <label>Estado
          {terminada ? <Estado estado="Terminada" /> :
            <select value={f.estado} onChange={e => poner('estado', e.target.value as EstadoTarea)}>
              <option>Programada</option><option>En curso</option><option>Bloqueada</option>
            </select>}
        </label>
        {f.estado === 'Bloqueada' && <label className="ancho">Motivo del bloqueo
          <input value={f.motivo_bloqueo ?? ''} maxLength={500} placeholder="Ej.: falta repuesto, espera de cliente…"
            onChange={e => poner('motivo_bloqueo', e.target.value)} /></label>}
        <label>Avance %<input type="number" min={0} max={100} value={f.avance ?? 0} disabled={terminada}
          onChange={e => poner('avance', Math.max(0, Math.min(100, Number(e.target.value))))} /></label>
        <label>Depende de
          <select value={f.depende_de ?? ''} onChange={e => poner('depende_de', e.target.value || null)}>
            <option value="">— Ninguna —</option>
            {posibles.map(t => <option key={t.id} value={t.id}>{t.titulo}</option>)}
          </select></label>
        <label className="check"><input type="checkbox" checked={!!f.terceros} onChange={e => poner('terceros', e.target.checked)} />Trabajo de terceros</label>
        {f.terceros && <>
          <label>Taller tercero
            <select value={f.taller_tercero_id ?? ''} onChange={e => poner('taller_tercero_id', e.target.value || null)}>
              <option value="">— Elegir o crear —</option>
              {talleres.map(t => <option key={t.id} value={t.id}>{t.nombre}{t.codigo_anac ? ' · ' + t.codigo_anac : ''}</option>)}
            </select></label>
          {!f.taller_tercero_id && <>
            <label>Taller nuevo<input value={nuevoTaller.nombre} placeholder="Nombre" onChange={e => setNuevoTaller({ ...nuevoTaller, nombre: e.target.value })} /></label>
            <label>Código ANAC<input value={nuevoTaller.codigo} placeholder="1B-206" onChange={e => setNuevoTaller({ ...nuevoTaller, codigo: e.target.value })} /></label>
          </>}
        </>}
        <label className="ancho">Notas / detalle
          <textarea value={f.descripcion ?? ''} maxLength={3000} onChange={e => poner('descripcion', e.target.value)} /></label>

        {nueva ? (
          <>
            <label>Inicio (RT)<input type="date" value={f.presupuesto_inicio ?? ''} onChange={e => poner('presupuesto_inicio', e.target.value)} /></label>
            <label>Hora<input type="time" value={hora(f.presupuesto_inicio_hora)} onChange={e => poner('presupuesto_inicio_hora', e.target.value)} /></label>
            <label>Fin (RT)<input type="date" value={f.presupuesto_fin ?? ''} onChange={e => poner('presupuesto_fin', e.target.value)} /></label>
            <label>Hora<input type="time" value={hora(f.presupuesto_fin_hora)} onChange={e => poner('presupuesto_fin_hora', e.target.value)} /></label>
            <p className="ancho muted chico">Las fechas RT quedan fijas como programación original. Después se reprograman las fechas TO, con motivo.</p>
          </>
        ) : (
          <div className="ancho">
            <p className="chico">
              <strong>TO</strong> {fechaCorta(tarea.programado_inicio)} {hora(tarea.programado_inicio_hora)} → {fechaCorta(tarea.programado_fin)} {hora(tarea.programado_fin_hora)}
              {'  ·  '}<span className="muted"><strong>RT</strong> {fechaCorta(tarea.presupuesto_inicio)} {hora(tarea.presupuesto_inicio_hora)} → {fechaCorta(tarea.presupuesto_fin)} {hora(tarea.presupuesto_fin_hora)}</span>
            </p>
            {(tarea.inicio_real || tarea.fin_real) && <p className="chico muted">Real: {tarea.inicio_real ? new Date(tarea.inicio_real).toLocaleString('es-AR') : '—'} → {tarea.fin_real ? new Date(tarea.fin_real).toLocaleString('es-AR') : '—'}</p>}
          </div>
        )}

        <fieldset className="ancho" style={{ border: '1px solid var(--line)', borderRadius: 8 }}>
          <legend className="muted chico">Ayudantes</legend>
          <div className="fila">
            {activos.filter(p => p.id !== f.responsable_id).map(p => (
              <label key={p.id} className="check">
                <input type="checkbox" checked={ayudantes.includes(p.id)}
                  onChange={e => setAyudantes(a => e.target.checked ? [...a, p.id] : a.filter(x => x !== p.id))} />{p.nombre}
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="fila" style={{ marginTop: '1rem' }}>
        {!nueva && <>
          <button onClick={() => setDialogo('reprogramar')} disabled={ocupado || terminada}>Reprogramar</button>
          <button onClick={() => setDialogo('qr')}>QR</button>
          <button onClick={marcarHecha} disabled={ocupado || terminada}>Marcar hecha</button>
          <button className="peligro" onClick={borrar} disabled={ocupado}>Borrar</button>
        </>}
        <span className="espacio" />
        <button onClick={cerrar}>Cancelar</button>
        <button className="primario" onClick={guardar} disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar'}</button>
      </div>

      {dialogo === 'reprogramar' && tarea && <Reprogramar tarea={tarea} cerrar={() => setDialogo('')} guardado={guardado} />}
      {dialogo === 'qr' && tarea && <QrTarea tarea={tarea} cerrar={() => setDialogo('')} />}
    </Dialogo>
  )
}

export function Reprogramar({ tarea, cerrar, guardado, inicio, fin }: { tarea: Tarea; cerrar: () => void; guardado: () => void; inicio?: string; fin?: string }) {
  const [v, setV] = useState({
    inicio: inicio ?? tarea.programado_inicio ?? hoy(), inicioHora: hora(tarea.programado_inicio_hora),
    fin: fin ?? tarea.programado_fin ?? hoy(), finHora: hora(tarea.programado_fin_hora), motivo: '',
  })
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  async function guardar() {
    if (!v.motivo.trim()) return setError('Indicá el motivo de la reprogramación.')
    if (v.fin + v.finHora < v.inicio + v.inicioHora) return setError('El fin no puede ser anterior al inicio.')
    setOcupado(true)
    const { error } = await supabase.rpc('reprogramar_tarea', {
      p_tarea: tarea.id, p_version: tarea.version, p_inicio: v.inicio, p_inicio_hora: v.inicioHora,
      p_fin: v.fin, p_fin_hora: v.finHora, p_motivo: v.motivo.trim(),
    })
    setOcupado(false)
    if (error) return setError(mensajeError(error))
    guardado()
  }
  return (
    <Dialogo chico titulo="Reprogramar (TO)" cerrar={cerrar}>
      <Aviso>{error}</Aviso>
      <div className="campos">
        <label>Inicio<input type="date" value={v.inicio} onChange={e => setV({ ...v, inicio: e.target.value })} /></label>
        <label>Hora<input type="time" value={v.inicioHora} onChange={e => setV({ ...v, inicioHora: e.target.value })} /></label>
        <label>Fin<input type="date" value={v.fin} onChange={e => setV({ ...v, fin: e.target.value })} /></label>
        <label>Hora<input type="time" value={v.finHora} onChange={e => setV({ ...v, finHora: e.target.value })} /></label>
        <label className="ancho">Motivo<textarea value={v.motivo} onChange={e => setV({ ...v, motivo: e.target.value })} /></label>
      </div>
      <div className="fila fin" style={{ marginTop: '1rem' }}>
        <button onClick={cerrar}>Cancelar</button>
        <button className="primario" onClick={guardar} disabled={ocupado}>Reprogramar</button>
      </div>
    </Dialogo>
  )
}

function QrTarea({ tarea, cerrar }: { tarea: Tarea; cerrar: () => void }) {
  const url = `${location.origin}/trabajo?tarea=${tarea.id}`
  return (
    <Dialogo chico titulo="QR de la tarea" cerrar={cerrar}>
      <div style={{ background: '#fff', padding: '1rem', borderRadius: 8, textAlign: 'center', color: '#000' }}>
        <Qr texto={url} tamano={280} />
        <p style={{ margin: '.5rem 0 0', fontWeight: 600 }}>{tarea.titulo}</p>
        {tarea.codigo && <p style={{ margin: 0 }}>{tarea.codigo}</p>}
      </div>
      <p className="muted chico">Pegalo en la carpeta o el componente. Al escanearlo, quien esté habilitado puede iniciar o detener esta tarea.</p>
      <div className="fila fin"><button onClick={() => window.print()}>Imprimir</button></div>
    </Dialogo>
  )
}

/** Tilde para marcar la tarea hecha desde la lista (Oficina). */
export function TickHecha({ tarea, hecho, error }: { tarea: Tarea; hecho: () => void; error: (m: string) => void }) {
  const [ocupado, setOcupado] = useState(false)
  const terminada = tarea.estado === 'Terminada'
  async function marcar() {
    if (terminada || !confirm('¿Marcar "' + tarea.titulo + '" como hecha? Se cierran los relojes abiertos.')) return
    setOcupado(true)
    const { error: e } = await supabase.rpc('terminar_tarea_oficina', { p_tarea: tarea.id, p_version: tarea.version, p_solicitud: nuevaSolicitud() })
    setOcupado(false)
    if (e) return error(mensajeError(e))
    hecho()
  }
  return (
    <input type="checkbox" className="tick" checked={terminada} disabled={terminada || ocupado}
      title={terminada ? 'Terminada' : 'Marcar como hecha'} aria-label={'Marcar hecha: ' + tarea.titulo}
      onClick={e => e.stopPropagation()} onChange={marcar} />
  )
}
