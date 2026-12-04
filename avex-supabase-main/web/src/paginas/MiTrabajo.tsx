import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { usePerfil } from '../lib/sesion'
import type { EstadoReloj, RelojAbierto, Tarea, TareaQR } from '../lib/tipos'
import { duracion, fechaCorta, mensajeError, nuevaSolicitud } from '../lib/util'
import { Aviso, Cargando, ChipMateriales, Dialogo, Estado, Progreso } from '../componentes/comunes'
import { PedirMaterial } from '../componentes/TablaMateriales'

type TareaMia = Tarea & { ordenes_trabajo: { numero: string; matricula: string | null } | null }
type Accion = 'ENTRADA' | 'BREAK' | 'VOLVER' | 'SALIDA' | 'INICIAR' | 'DETENER' | 'TERMINAR'

const NOMBRE: Record<Accion, string> = {
  ENTRADA: 'Entrada', BREAK: 'Break', VOLVER: 'Volver del break', SALIDA: 'Salida',
  INICIAR: 'Iniciar', DETENER: 'Detener', TERMINAR: 'Terminar',
}

export default function MiTrabajo() {
  const yo = usePerfil()
  const [params, setParams] = useSearchParams()
  const scan = params.get('scan')
  const tareaQr = params.get('tarea')

  const [estado, setEstado] = useState<EstadoReloj | null>(null)
  const [abiertos, setAbiertos] = useState<RelojAbierto[]>([])
  const [tareas, setTareas] = useState<TareaMia[] | null>(null)
  const [qr, setQr] = useState<TareaQR | null>(null)
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [confirmarDep, setConfirmarDep] = useState<{ tarea: string; titulo: string; dep: string; depEstado: string | null } | null>(null)
  const [ahora, setAhora] = useState(Date.now())
  const [pidiendo, setPidiendo] = useState<{ id: string; titulo: string } | null>(null)
  // Si una acción falla por red, el reintento usa el mismo id y no se duplica.
  const pendiente = useRef<{ clave: string; id: string } | null>(null)

  const cargar = useCallback(async () => {
    const [e, a, t] = await Promise.all([
      supabase.from('estado_reloj').select('*').eq('persona_id', yo.id).maybeSingle(),
      supabase.from('relojes_abiertos').select('*, movimientos(en)').eq('persona_id', yo.id),
      supabase.from('tareas').select('*, ordenes_trabajo(numero, matricula), tarea_ayudantes(persona_id), materiales!materiales_tarea_id_fkey(estado)')
        .neq('estado', 'Terminada').order('programado_inicio', { nullsFirst: false }),
    ])
    const err = e.error ?? a.error ?? t.error
    if (err) { setError(mensajeError(err)); return }
    setEstado((e.data as EstadoReloj | null) ?? { persona_id: yo.id, presencia: 'fuera', lugar: null, ultimo_mov: null })
    setAbiertos((a.data ?? []) as RelojAbierto[])
    // Oficina ve todas las tareas; acá sólo van las propias o donde ayuda.
    setTareas(((t.data ?? []) as TareaMia[]).filter(x =>
      x.responsable_id === yo.id || x.tarea_ayudantes?.some(h => h.persona_id === yo.id)))
  }, [yo.id])

  useEffect(() => { cargar() }, [cargar])
  useEffect(() => { const i = setInterval(() => setAhora(Date.now()), 30000); return () => clearInterval(i) }, [])
  useEffect(() => {
    if (!tareaQr) { setQr(null); return }
    supabase.rpc('tarea_para_fichar', { p_tarea: tareaQr }).then(({ data, error }) => {
      if (error) setError(mensajeError(error))
      else if (!data) setError('No se encontró la tarea del QR.')
      else setQr(data as TareaQR)
    })
  }, [tareaQr])

  async function fichar(accion: Accion, tarea?: string, dependenciaAceptada = false) {
    if (!estado) return
    const clave = accion + ':' + (tarea ?? '')
    const solicitud = pendiente.current?.clave === clave ? pendiente.current.id : nuevaSolicitud()
    pendiente.current = { clave, id: solicitud }
    setOcupado(true); setError(''); setOk('')
    const { error } = await supabase.rpc('fichar', {
      p_accion: accion, p_solicitud: solicitud, p_tarea: tarea ?? null,
      p_qr: tarea ? null : scan, p_dependencia_aceptada: dependenciaAceptada, p_ultimo_mov: estado.ultimo_mov,
    })
    setOcupado(false)
    if (error) {
      setError(mensajeError(error))
      if (!/Failed to fetch|NetworkError|Load failed/i.test(error.message)) pendiente.current = null
      await cargar()
      return
    }
    pendiente.current = null
    setOk('Listo: ' + NOMBRE[accion].toLowerCase() + '.')
    if (!tarea && scan) { params.delete('scan'); setParams(params, { replace: true }) }
    await cargar()
    if (tareaQr) supabase.rpc('tarea_para_fichar', { p_tarea: tareaQr }).then(({ data }) => data && setQr(data as TareaQR))
  }

  async function iniciar(id: string, titulo: string) {
    const { data } = await supabase.rpc('tarea_para_fichar', { p_tarea: id })
    const t = data as TareaQR | null
    if (t?.depende_de_titulo) {
      setConfirmarDep({ tarea: id, titulo, dep: t.depende_de_titulo, depEstado: t.depende_de_estado })
      return
    }
    fichar('INICIAR', id)
  }

  if (!estado || !tareas) return error ? <Aviso>{error}</Aviso> : <Cargando />

  const p = estado.presencia
  const abierto = (id: string) => abiertos.find(a => a.tarea_id === id)
  const desde = (id: string) => { const a = abierto(id); return a?.movimientos?.en ? duracion((ahora - Date.parse(a.movimientos.en)) / 1000) : '' }

  function Acciones({ id, titulo, estadoTarea, responsable }: { id: string; titulo: string; estadoTarea: string; responsable: string | null }) {
    const ab = !!abierto(id)
    return (
      <div className="fila">
        {!ab && <button className="primario" disabled={ocupado || p !== 'dentro' || estadoTarea === 'Bloqueada' || estadoTarea === 'Terminada'}
          onClick={() => iniciar(id, titulo)}>Iniciar</button>}
        {ab && <button disabled={ocupado} onClick={() => fichar('DETENER', id)}>Detener</button>}
        {responsable === yo.id && estadoTarea !== 'Terminada' &&
          <button disabled={ocupado} onClick={() => { if (confirm('¿Terminar "' + titulo + '"? Se cierran los relojes abiertos.')) fichar('TERMINAR', id) }}>Terminar</button>}
        {estadoTarea !== 'Terminada' && <button className="enlace" onClick={() => setPidiendo({ id, titulo })}>Pedir material</button>}
      </div>
    )
  }

  return (
    <>
      <h1>Mi trabajo</h1>
      <Aviso>{error}</Aviso>
      <Aviso tipo="ok">{ok}</Aviso>

      <section className="panel">
        <div className="fila">
          <h2 className="espacio">Presencia: <span className={'p-' + p}>{p === 'dentro' ? 'En el taller' : p === 'break' ? 'En break' : 'Fuera'}</span></h2>
          {estado.lugar && p !== 'fuera' && <span className="muted">{estado.lugar === 'H001' ? 'Hangar Ubrix' : estado.lugar}</span>}
        </div>
        {scan ? (
          <div className="fila">
            {p === 'fuera' && <button className="primario grande" disabled={ocupado} onClick={() => fichar('ENTRADA')}>Entrada</button>}
            {p === 'dentro' && <button className="grande" disabled={ocupado} onClick={() => fichar('BREAK')}>Break</button>}
            {p === 'break' && <button className="primario grande" disabled={ocupado} onClick={() => fichar('VOLVER')}>Volver del break</button>}
            {p !== 'fuera' && <button className="grande peligro" disabled={ocupado}
              onClick={() => { if (abiertos.length === 0 || confirm('Tenés tareas abiertas: se detienen al salir. ¿Registrar salida?')) fichar('SALIDA') }}>Salida</button>}
          </div>
        ) : (
          <p className="muted">Para registrar entrada, break o salida escaneá con el celular el QR de la TV del hangar.</p>
        )}
      </section>

      {qr && (
        <section className="panel">
          <div className="fila"><h2 className="espacio">Tarea escaneada</h2>
            <button className="enlace" onClick={() => { params.delete('tarea'); setParams(params, { replace: true }) }}>Cerrar</button></div>
          <div className={'tarjeta-tarea' + (abierto(qr.id) ? ' abierta' : '')}>
            <div className="fila"><strong className="espacio">{qr.titulo}</strong><Estado estado={qr.estado} /></div>
            <span className="muted chico">{[qr.ot, qr.matricula, qr.codigo].filter(Boolean).join(' · ')}</span>
            {qr.descripcion && <p>{qr.descripcion}</p>}
            {qr.motivo_bloqueo && <Aviso tipo="atencion">Bloqueada: {qr.motivo_bloqueo}</Aviso>}
            {abierto(qr.id) && <span className="chico">En curso hace {desde(qr.id)}</span>}
            <Acciones id={qr.id} titulo={qr.titulo} estadoTarea={qr.estado} responsable={qr.responsable_id} />
          </div>
        </section>
      )}

      <section className="panel">
        <h2>Mis tareas</h2>
        {p !== 'dentro' && <p className="muted chico">Para iniciar una tarea primero registrá tu entrada.</p>}
        {tareas.length === 0 && <p className="muted">No tenés tareas pendientes.</p>}
        <div className="grilla">
          {tareas.map(t => (
            <div key={t.id} className={'tarjeta-tarea' + (abierto(t.id) ? ' abierta' : '')}>
              <div className="fila"><strong className="espacio">{t.titulo}</strong><ChipMateriales materiales={t.materiales} /><Estado estado={t.estado} /></div>
              <span className="muted chico">
                {[t.ordenes_trabajo?.numero, t.ordenes_trabajo?.matricula, t.codigo].filter(Boolean).join(' · ')}
                {' · '}{fechaCorta(t.programado_inicio)} → {fechaCorta(t.programado_fin)}
                {t.responsable_id !== yo.id && ' · ayudante'}
              </span>
              <Progreso avance={t.avance} estado={t.estado} />
              {t.motivo_bloqueo && <span className="chico" style={{ color: 'var(--red)' }}>Bloqueada: {t.motivo_bloqueo}</span>}
              {abierto(t.id) && <span className="chico" style={{ color: 'var(--cyan)' }}>En curso hace {desde(t.id)}</span>}
              <Acciones id={t.id} titulo={t.titulo} estadoTarea={t.estado} responsable={t.responsable_id} />
            </div>
          ))}
        </div>
      </section>

      {pidiendo && (
        <Dialogo chico titulo="Pedir material" cerrar={() => setPidiendo(null)}>
          <PedirMaterial tarea={pidiendo} cerrar={() => setPidiendo(null)} pedido={() => { setPidiendo(null); setOk('Pedido enviado a Compras.') }} />
        </Dialogo>
      )}
      {confirmarDep && (
        <Dialogo chico titulo="Tarea con dependencia" cerrar={() => setConfirmarDep(null)}>
          <p>“{confirmarDep.titulo}” depende de <strong>{confirmarDep.dep}</strong>
            {confirmarDep.depEstado && <> ({confirmarDep.depEstado})</>}.</p>
          {confirmarDep.depEstado !== 'Terminada' && <Aviso tipo="atencion">La tarea previa todavía no está terminada.</Aviso>}
          <div className="fila fin">
            <button onClick={() => setConfirmarDep(null)}>Cancelar</button>
            <button className="primario" onClick={() => { const c = confirmarDep; setConfirmarDep(null); fichar('INICIAR', c.tarea, true) }}>Iniciar igual</button>
          </div>
        </Dialogo>
      )}
    </>
  )
}
