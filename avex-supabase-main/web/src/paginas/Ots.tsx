import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import type { Aeronave, Cliente, OrdenTrabajo } from '../lib/tipos'
import { fechaCorta, hoy, mensajeError, nuevaSolicitud } from '../lib/util'
import { Aviso, Cargando, Dialogo } from '../componentes/comunes'

type Ot = OrdenTrabajo & { tareas: { count: number }[] }

export default function Ots() {
  const ir = useNavigate()
  const [ots, setOts] = useState<Ot[] | null>(null)
  const [clientes, setClientes] = useState<Cliente[]>([])
  const [aeronaves, setAeronaves] = useState<Aeronave[]>([])
  const [ultimo, setUltimo] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [nueva, setNueva] = useState<'' | 'cliente' | 'interna'>('')
  const [verCerradas, setVerCerradas] = useState(false)

  const cargar = useCallback(async () => {
    const [o, c, a, n] = await Promise.all([
      supabase.from('ordenes_trabajo').select('*, tareas(count)').order('creado_en', { ascending: false }),
      supabase.from('clientes').select('*').order('codigo'),
      supabase.from('aeronaves').select('*').order('matricula'),
      supabase.from('contador_ot').select('ultimo').maybeSingle(),
    ])
    const err = o.error ?? c.error ?? a.error
    if (err) return setError(mensajeError(err))
    setOts(o.data as Ot[]); setClientes(c.data as Cliente[]); setAeronaves(a.data as Aeronave[])
    setUltimo(n.data?.ultimo ?? null)
  }, [])
  useEffect(() => { cargar() }, [cargar])

  const cliente = useMemo(() => new Map(clientes.map(c => [c.id, c])), [clientes])

  async function cambiarEstado(o: Ot) {
    const estado = o.estado === 'Abierta' ? 'Cerrada' : 'Abierta'
    if (!confirm(`¿${estado === 'Cerrada' ? 'Cerrar' : 'Reabrir'} la OT ${o.numero}?`)) return
    const { error } = await supabase.from('ordenes_trabajo').update({ estado }).eq('id', o.id)
    if (error) setError(mensajeError(error)); else cargar()
  }

  if (!ots) return error ? <Aviso>{error}</Aviso> : <Cargando />
  const visibles = ots.filter(o => verCerradas || o.estado === 'Abierta')

  return (
    <>
      <div className="fila" style={{ marginBottom: '.75rem' }}>
        <h1 className="espacio" style={{ margin: 0 }}>Órdenes de trabajo</h1>
        <label className="check"><input type="checkbox" checked={verCerradas} onChange={e => setVerCerradas(e.target.checked)} />Ver cerradas</label>
        <button onClick={() => setNueva('interna')}>OT interna</button>
        <button className="primario" onClick={() => setNueva('cliente')}>Nueva OT</button>
      </div>
      <Aviso>{error}</Aviso>
      <div className="panel tabla">
        <table>
          <thead><tr><th>Número</th><th>Matrícula</th><th>Cliente</th><th>Apertura</th><th>Descripción</th><th>Tareas</th><th>Estado</th><th /></tr></thead>
          <tbody>
            {visibles.map(o => {
              const c = o.cliente_id ? cliente.get(o.cliente_id) : null
              return (
                <tr key={o.id} className="clic" onClick={() => ir('/ot/' + o.id)}>
                  <td><strong>{o.numero}</strong>{o.revisar && <div className="chico" style={{ color: 'var(--gold)' }}>Revisar: {o.revisar}</div>}</td>
                  <td>{o.matricula ?? <span className="muted">interna</span>}</td>
                  <td>{c ? `${String(c.codigo).padStart(2, '0')} · ${c.nombre}` : '—'}</td>
                  <td>{fechaCorta(o.fecha_apertura)}</td>
                  <td className="chico">{o.descripcion}</td>
                  <td>{o.tareas?.[0]?.count ?? 0}</td>
                  <td>{o.estado}</td>
                  <td><button onClick={e => { e.stopPropagation(); cambiarEstado(o) }}>{o.estado === 'Abierta' ? 'Cerrar' : 'Reabrir'}</button></td>
                </tr>
              )
            })}
            {visibles.length === 0 && <tr><td colSpan={8} className="muted">No hay OT.</td></tr>}
          </tbody>
        </table>
      </div>
      {nueva === 'cliente' && <NuevaOt clientes={clientes} aeronaves={aeronaves} ultimo={ultimo}
        cerrar={() => setNueva('')} creada={id => { setNueva(''); if (id) ir('/ot/' + id); else cargar() }} />}
      {nueva === 'interna' && <NuevaInterna cerrar={() => setNueva('')} creada={() => { setNueva(''); cargar() }} />}
    </>
  )
}

function NuevaOt({ clientes, aeronaves, ultimo, cerrar, creada }: {
  clientes: Cliente[]; aeronaves: Aeronave[]; ultimo: number | null; cerrar: () => void; creada: (id?: string) => void
}) {
  const [v, setV] = useState({ matricula: '', fecha: hoy(), descripcion: '', codigo: '', nombre: '' })
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [solicitud] = useState(nuevaSolicitud)   // el mismo id si se reintenta

  const matricula = v.matricula.trim().toUpperCase()
  const aeronave = aeronaves.find(a => a.matricula === matricula)
  const codigo = aeronave ? clientes.find(c => c.id === aeronave.cliente_id)?.codigo : (v.codigo ? Number(v.codigo) : undefined)
  const clienteExistente = codigo != null ? clientes.find(c => c.codigo === codigo) : undefined
  const siguiente = ultimo == null ? null : (ultimo + 1) % 1000
  const vista = codigo != null && siguiente != null && v.fecha
    ? `${String(codigo).padStart(2, '0')}-${v.fecha.slice(2, 4)}-${String(siguiente).padStart(3, '0')}` : null

  async function crear() {
    setError('')
    if (!matricula) return setError('Escribí la matrícula.')
    if (!aeronave && !v.codigo) return setError('La matrícula es nueva: indicá el código de cliente.')
    if (!aeronave && !clienteExistente && !v.nombre.trim()) return setError('El cliente es nuevo: escribí su nombre.')
    setOcupado(true)
    const { data, error } = await supabase.rpc('crear_ot', {
      p_solicitud: solicitud, p_matricula: matricula, p_fecha_apertura: v.fecha, p_descripcion: v.descripcion.trim(),
      p_cliente_codigo: aeronave ? null : Number(v.codigo), p_cliente_nombre: clienteExistente ? null : v.nombre.trim() || null,
    })
    setOcupado(false)
    if (error) return setError(mensajeError(error))
    creada((data as { id?: string })?.id)
  }

  return (
    <Dialogo chico titulo="Nueva OT" cerrar={cerrar}>
      <Aviso>{error}</Aviso>
      <div className="campos">
        <label className="ancho">Matrícula
          <input list="matriculas" value={v.matricula} placeholder="LV-XXX" autoFocus
            onChange={e => setV({ ...v, matricula: e.target.value.toUpperCase() })} />
          <datalist id="matriculas">{aeronaves.map(a => <option key={a.matricula} value={a.matricula} />)}</datalist>
        </label>
        {matricula && aeronave && <p className="ancho chico muted">Cliente: {String(codigo).padStart(2, '0')} · {clienteExistente?.nombre}</p>}
        {matricula && !aeronave && <>
          <p className="ancho chico" style={{ color: 'var(--gold)' }}>Matrícula nueva: se registra con el cliente que elijas.</p>
          <label>Código de cliente
            <input type="number" min={1} max={99} list="codigos" value={v.codigo} onChange={e => setV({ ...v, codigo: e.target.value })} />
            <datalist id="codigos">{clientes.map(c => <option key={c.id} value={c.codigo}>{c.nombre}</option>)}</datalist>
          </label>
          {v.codigo && (clienteExistente
            ? <p className="chico muted">{clienteExistente.nombre}</p>
            : <label>Nombre del cliente nuevo<input value={v.nombre} onChange={e => setV({ ...v, nombre: e.target.value })} /></label>)}
        </>}
        <label>Fecha de apertura<input type="date" value={v.fecha} onChange={e => setV({ ...v, fecha: e.target.value })} /></label>
        <label className="ancho">Descripción<textarea value={v.descripcion} onChange={e => setV({ ...v, descripcion: e.target.value })} /></label>
      </div>
      {vista && <p>Número que se asignará: <strong>{vista}</strong> <span className="muted chico">(si nadie crea otra antes)</span></p>}
      <div className="fila fin">
        <button onClick={cerrar}>Cancelar</button>
        <button className="primario" onClick={crear} disabled={ocupado}>Crear OT</button>
      </div>
    </Dialogo>
  )
}

function NuevaInterna({ cerrar, creada }: { cerrar: () => void; creada: () => void }) {
  const [numero, setNumero] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [error, setError] = useState('')
  async function crear() {
    if (!numero.trim()) return setError('Escribí el nombre (por ejemplo TALLER o PAÑOL).')
    const { error } = await supabase.from('ordenes_trabajo').insert({ tipo: 'interna', numero: numero.trim().toUpperCase(), descripcion })
    if (error) return setError(mensajeError(error))
    creada()
  }
  return (
    <Dialogo chico titulo="OT interna" cerrar={cerrar}>
      <Aviso>{error}</Aviso>
      <p className="muted chico">Para trabajo propio del taller, sin aeronave ni cliente. No usa el correlativo.</p>
      <div className="campos">
        <label className="ancho">Nombre<input value={numero} onChange={e => setNumero(e.target.value)} autoFocus /></label>
        <label className="ancho">Descripción<textarea value={descripcion} onChange={e => setDescripcion(e.target.value)} /></label>
      </div>
      <div className="fila fin"><button onClick={cerrar}>Cancelar</button><button className="primario" onClick={crear}>Crear</button></div>
    </Dialogo>
  )
}
