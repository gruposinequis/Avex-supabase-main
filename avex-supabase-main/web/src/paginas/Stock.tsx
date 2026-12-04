import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Articulo, Lote, Material, MovimientoStock, StockArticulo } from '../lib/tipos'
import { csv, descargar, diasEntre, fechaCorta, horaDe, hoy, mensajeError } from '../lib/util'
import { Aviso, Cargando, Dialogo } from '../componentes/comunes'

type Mov = MovimientoStock & { articulos: { descripcion: string; unidad: string } | null }
type OtCorta = { id: string; numero: string; matricula: string | null }

const vencePronto = (d: string | null) => !!d && diasEntre(hoy(), d) <= 60

export default function Stock() {
  const [stock, setStock] = useState<StockArticulo[] | null>(null)
  const [movs, setMovs] = useState<Mov[]>([])
  const [ots, setOts] = useState<OtCorta[]>([])
  const [nombres, setNombres] = useState<Map<string, string>>(new Map())
  const [error, setError] = useState('')
  const [filtro, setFiltro] = useState({ texto: '', clase: '', bajo: false, inactivos: false })
  const [editando, setEditando] = useState<StockArticulo | 'nuevo' | null>(null)
  const [moviendo, setMoviendo] = useState<{ articulo?: StockArticulo; tipo: MovimientoStock['tipo'] } | null>(null)

  const cargar = useCallback(async () => {
    const [s, m, o, p] = await Promise.all([
      supabase.from('stock_actual').select('*').order('descripcion'),
      supabase.from('movimientos_stock').select('*, articulos(descripcion, unidad)').order('fecha', { ascending: false }).limit(60),
      supabase.from('ordenes_trabajo').select('id, numero, matricula').eq('estado', 'Abierta').order('creado_en', { ascending: false }),
      supabase.from('personas').select('id, nombre'),
    ])
    const err = s.error ?? m.error ?? o.error
    if (err) return setError(mensajeError(err))
    setError('')
    setStock(s.data as StockArticulo[]); setMovs(m.data as Mov[]); setOts(o.data as OtCorta[])
    setNombres(new Map((p.data ?? []).map(x => [x.id, x.nombre])))
  }, [])
  useEffect(() => { cargar() }, [cargar])

  const visibles = useMemo(() => (stock ?? []).filter(a => {
    if (!filtro.inactivos && !a.activo) return false
    if (filtro.clase && a.clase !== filtro.clase) return false
    if (filtro.bajo && !a.bajo_minimo) return false
    if (filtro.texto && !`${a.part_number ?? ''} ${a.descripcion} ${a.ubicacion ?? ''}`.toLowerCase().includes(filtro.texto.toLowerCase())) return false
    return true
  }), [stock, filtro])

  if (!stock) return error ? <Aviso>{error}</Aviso> : <Cargando />
  const bajos = stock.filter(a => a.bajo_minimo).length
  const vencen = stock.filter(a => vencePronto(a.proximo_vencimiento)).length
  const numeroOt = new Map(ots.map(o => [o.id, o.numero]))

  function exportar() {
    descargar(`stock-${hoy()}.csv`, csv([
      ['Tipo', 'P/N', 'Descripción', 'Ubicación', 'Existencia', 'Unidad', 'Mínimo', 'Próximo vencimiento'],
      ...visibles.map(a => [a.clase, a.part_number, a.descripcion, a.ubicacion, a.controla_stock ? a.existencia : '', a.unidad, a.stock_minimo, a.proximo_vencimiento]),
    ]))
  }

  return (
    <>
      <div className="fila" style={{ marginBottom: '.75rem' }}>
        <h1 className="espacio" style={{ margin: 0 }}>Stock</h1>
        <button onClick={exportar}>CSV</button>
        <button onClick={() => setMoviendo({ tipo: 'Entrada' })}>Registrar movimiento</button>
        <button className="primario" onClick={() => setEditando('nuevo')}>Nuevo artículo</button>
      </div>
      <Aviso>{error}</Aviso>
      <div className="panel fila">
        {bajos > 0 && <button className="chip" style={{ color: 'var(--red)' }} onClick={() => setFiltro({ ...filtro, bajo: !filtro.bajo })}>Bajo mínimo: {bajos}</button>}
        {vencen > 0 && <span className="chip" style={{ color: 'var(--gold)' }}>Vencen en 60 días: {vencen}</span>}
        <input placeholder="Buscar P/N, descripción, ubicación…" value={filtro.texto} onChange={e => setFiltro({ ...filtro, texto: e.target.value })} aria-label="Buscar" />
        <select value={filtro.clase} onChange={e => setFiltro({ ...filtro, clase: e.target.value })} aria-label="Tipo">
          <option value="">Todo</option><option>Consumible</option><option>Repuesto</option><option>Herramienta</option>
        </select>
        <label className="check"><input type="checkbox" checked={filtro.bajo} onChange={e => setFiltro({ ...filtro, bajo: e.target.checked })} />Sólo bajo mínimo</label>
        <label className="check"><input type="checkbox" checked={filtro.inactivos} onChange={e => setFiltro({ ...filtro, inactivos: e.target.checked })} />Ver dados de baja</label>
      </div>

      <div className="panel tabla">
        <table>
          <thead><tr><th>Tipo</th><th>P/N</th><th>Descripción</th><th>Ubicación</th><th>Existencia</th><th>Mínimo</th><th>Vence</th><th /></tr></thead>
          <tbody>
            {visibles.map(a => (
              <tr key={a.id} className={a.activo ? '' : 'muted'}>
                <td className="chico">{a.clase}</td>
                <td>{a.part_number ?? '—'}</td>
                <td>{a.descripcion}</td>
                <td className="chico">{a.ubicacion ?? '—'}</td>
                <td style={a.bajo_minimo ? { color: 'var(--red)', fontWeight: 600 } : undefined}>
                  {a.controla_stock ? `${a.existencia} ${a.unidad}` : <span className="muted chico">no lleva stock</span>}</td>
                <td>{a.controla_stock ? a.stock_minimo : '—'}</td>
                <td style={vencePronto(a.proximo_vencimiento) ? { color: 'var(--gold)' } : undefined}>{fechaCorta(a.proximo_vencimiento)}</td>
                <td className="fila" style={{ flexWrap: 'nowrap' }}>
                  {a.controla_stock && a.activo && <>
                    <button onClick={() => setMoviendo({ articulo: a, tipo: 'Entrada' })}>+ Entrada</button>
                    <button onClick={() => setMoviendo({ articulo: a, tipo: 'Salida' })} disabled={a.existencia <= 0}>− Salida</button>
                  </>}
                  <button onClick={() => setEditando(a)}>Editar</button>
                </td>
              </tr>
            ))}
            {visibles.length === 0 && <tr><td colSpan={8} className="muted">{stock.length ? 'Nada con estos filtros.' : 'Todavía no hay artículos. Cargá los consumibles que usan seguido con "Nuevo artículo".'}</td></tr>}
          </tbody>
        </table>
      </div>

      <h2>Últimos movimientos</h2>
      <div className="panel tabla">
        <table>
          <thead><tr><th>Fecha</th><th>Artículo</th><th>Movimiento</th><th>Lote</th><th>OT</th><th>Origen / certificado</th><th>Quién</th><th>Obs.</th></tr></thead>
          <tbody>
            {movs.map(m => {
              const signo = m.tipo === 'Salida' ? -m.cantidad : m.cantidad
              return (
                <tr key={m.id}>
                  <td className="chico">{fechaCorta(m.fecha.slice(0, 10))} {horaDe(m.fecha)}</td>
                  <td>{m.articulos?.descripcion}</td>
                  <td style={{ color: signo < 0 ? 'var(--red)' : 'var(--green)' }}>{m.tipo} {signo > 0 ? '+' : ''}{signo} {m.articulos?.unidad}</td>
                  <td className="chico">{m.lote ?? '—'}{m.vencimiento && <div className="muted">vence {fechaCorta(m.vencimiento)}</div>}</td>
                  <td className="chico">{m.ot_id ? numeroOt.get(m.ot_id) ?? 'OT cerrada' : '—'}</td>
                  <td className="chico">{[m.origen, m.certificado].filter(Boolean).join(' · ') || '—'}</td>
                  <td className="chico">{nombres.get(m.registrado_por ?? '') ?? '—'}</td>
                  <td className="chico">{m.observacion ?? ''}</td>
                </tr>
              )
            })}
            {movs.length === 0 && <tr><td colSpan={8} className="muted">Sin movimientos.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="muted chico">Los movimientos no se editan ni se borran: si algo se cargó mal, registrá un ajuste con el motivo. Los repuestos que trae el cliente o se compran para una OT se siguen en Compras y en la OT, no acá.</p>

      {editando && <Dialogo titulo={editando === 'nuevo' ? 'Nuevo artículo' : 'Editar artículo'} cerrar={() => setEditando(null)} chico>
        <EditorArticulo articulo={editando === 'nuevo' ? null : editando} cerrar={() => setEditando(null)} guardado={() => { setEditando(null); cargar() }} />
      </Dialogo>}
      {moviendo && <Dialogo titulo="Movimiento de stock" cerrar={() => setMoviendo(null)} chico>
        <Movimiento articulos={stock.filter(a => a.controla_stock && a.activo)} articulo={moviendo.articulo} tipo={moviendo.tipo} ots={ots}
          cerrar={() => setMoviendo(null)} hecho={() => { setMoviendo(null); cargar() }} />
      </Dialogo>}
    </>
  )
}

function EditorArticulo({ articulo, cerrar, guardado }: { articulo: Articulo | null; cerrar: () => void; guardado: () => void }) {
  const [f, setF] = useState({
    clase: articulo?.clase ?? 'Consumible', part_number: articulo?.part_number ?? '', descripcion: articulo?.descripcion ?? '',
    unidad: articulo?.unidad ?? 'u', controla_stock: articulo?.controla_stock ?? true, stock_minimo: String(articulo?.stock_minimo ?? 0),
    ubicacion: articulo?.ubicacion ?? '', activo: articulo?.activo ?? true,
  })
  const [error, setError] = useState('')
  async function guardar() {
    if (!f.descripcion.trim()) return setError('Falta la descripción.')
    const datos = {
      clase: f.clase, part_number: f.part_number.trim() || null, descripcion: f.descripcion.trim(), unidad: f.unidad.trim() || 'u',
      controla_stock: f.controla_stock, stock_minimo: Number(f.stock_minimo) || 0, ubicacion: f.ubicacion.trim() || null, activo: f.activo,
    }
    const { error } = articulo
      ? await supabase.from('articulos').update({ ...datos, version: articulo.version }).eq('id', articulo.id)
      : await supabase.from('articulos').insert(datos)
    if (error) return setError(/articulos_unico/.test(error.message) ? 'Ya existe un artículo con ese P/N y descripción.' : mensajeError(error))
    guardado()
  }
  return (
    <div className="campos">
      <Aviso>{error}</Aviso>
      <label>Tipo<select value={f.clase} onChange={e => setF({ ...f, clase: e.target.value as Articulo['clase'], controla_stock: e.target.value === 'Consumible' ? true : f.controla_stock })}>
        <option>Consumible</option><option>Repuesto</option><option>Herramienta</option></select></label>
      <label>P/N<input value={f.part_number} onChange={e => setF({ ...f, part_number: e.target.value })} /></label>
      <label className="ancho">Descripción<input value={f.descripcion} autoFocus onChange={e => setF({ ...f, descripcion: e.target.value })} /></label>
      <label>Unidad<input value={f.unidad} placeholder="u, l, kg, cart, m" onChange={e => setF({ ...f, unidad: e.target.value })} /></label>
      <label>Ubicación<input value={f.ubicacion} placeholder="Estante A2" onChange={e => setF({ ...f, ubicacion: e.target.value })} /></label>
      <label className="check"><input type="checkbox" checked={f.controla_stock} onChange={e => setF({ ...f, controla_stock: e.target.checked })} />Controla stock (entradas y salidas)</label>
      {f.controla_stock && <label>Stock mínimo<input type="number" min={0} step="any" value={f.stock_minimo} onChange={e => setF({ ...f, stock_minimo: e.target.value })} /></label>}
      {articulo && <label className="check"><input type="checkbox" checked={f.activo} onChange={e => setF({ ...f, activo: e.target.checked })} />Activo</label>}
      <div className="ancho fila fin"><button onClick={cerrar}>Cancelar</button><button className="primario" onClick={guardar}>Guardar</button></div>
    </div>
  )
}

/** Entrada, salida o ajuste. Con `material`, es la salida de ese material de la OT (queda Entregado). */
export function Movimiento({ articulos, articulo, tipo: tipoInicial = 'Entrada', ots, material, cerrar, hecho }: {
  articulos: StockArticulo[]; articulo?: StockArticulo; tipo?: MovimientoStock['tipo']; ots: OtCorta[]
  material?: Material; cerrar: () => void; hecho: () => void
}) {
  const [f, setF] = useState({
    articulo_id: articulo?.id ?? material?.articulo_id ?? '', tipo: material ? 'Salida' as const : tipoInicial,
    cantidad: String(material?.cantidad ?? 1), lote: '', vencimiento: '', origen: '', certificado: '',
    ot_id: material?.ot_id ?? '', observacion: '',
  })
  const [lotes, setLotes] = useState<Lote[]>([])
  const [error, setError] = useState('')
  const a = articulos.find(x => x.id === f.articulo_id)

  useEffect(() => {
    if (!f.articulo_id) return setLotes([])
    supabase.from('stock_lotes').select('*').eq('articulo_id', f.articulo_id).order('vencimiento', { nullsFirst: false }).then(({ data }) => {
      const l = (data ?? []) as Lote[]
      setLotes(l)
      // Sale primero lo que vence primero.
      setF(v => v.tipo !== 'Entrada' && !v.lote && l[0]?.lote ? { ...v, lote: l[0].lote } : v)
    })
  }, [f.articulo_id])

  async function registrar() {
    setError('')
    const cant = Number(f.cantidad)
    if (!a) return setError('Elegí el artículo.')
    if (!cant || (f.tipo !== 'Ajuste' && cant < 0)) return setError('La cantidad no es válida.')
    if (f.tipo === 'Ajuste' && !f.observacion.trim()) return setError('Un ajuste necesita el motivo (ej.: conteo físico, vencido, roto).')
    const { error } = await supabase.from('movimientos_stock').insert({
      articulo_id: a.id, tipo: f.tipo, cantidad: cant, lote: f.lote.trim() || null,
      vencimiento: f.tipo === 'Entrada' ? f.vencimiento || null : null,
      origen: f.tipo === 'Entrada' ? f.origen.trim() || null : null, certificado: f.tipo === 'Entrada' ? f.certificado.trim() || null : null,
      ot_id: f.tipo === 'Salida' ? f.ot_id || null : null, material_id: material?.id ?? null, observacion: f.observacion.trim() || null,
    })
    if (error) return setError(mensajeError(error))
    hecho()
  }

  const conLote = lotes.some(l => l.lote)
  return (
    <div className="campos">
      <Aviso>{error}</Aviso>
      {material && <p className="ancho muted chico">Para: {material.descripcion} · {material.cantidad} {material.unidad}</p>}
      <label className="ancho">Artículo<select value={f.articulo_id} disabled={!!articulo} onChange={e => setF({ ...f, articulo_id: e.target.value, lote: '' })}>
        <option value="">— Elegir —</option>
        {articulos.map(x => <option key={x.id} value={x.id}>{x.descripcion}{x.part_number ? ` (${x.part_number})` : ''} · hay {x.existencia} {x.unidad}</option>)}
      </select></label>
      {!material && <label>Movimiento<select value={f.tipo} onChange={e => setF({ ...f, tipo: e.target.value as MovimientoStock['tipo'], lote: '' })}>
        <option>Entrada</option><option>Salida</option><option>Ajuste</option></select></label>}
      <label>Cantidad{a && ` (${a.unidad})`}<input type="number" step="any" value={f.cantidad} onChange={e => setF({ ...f, cantidad: e.target.value })} /></label>
      {f.tipo === 'Entrada' ? <>
        <label>Lote / partida<input value={f.lote} onChange={e => setF({ ...f, lote: e.target.value })} /></label>
        <label>Vence<input type="date" value={f.vencimiento} onChange={e => setF({ ...f, vencimiento: e.target.value })} /></label>
        <label>Proveedor / origen<input value={f.origen} onChange={e => setF({ ...f, origen: e.target.value })} /></label>
        <label>Remito / certificado<input value={f.certificado} onChange={e => setF({ ...f, certificado: e.target.value })} /></label>
      </> : conLote && (
        <label>Lote<select value={f.lote} onChange={e => setF({ ...f, lote: e.target.value })}>
          <option value="">— Elegir —</option>
          {lotes.map(l => <option key={l.lote ?? ''} value={l.lote ?? ''}>{l.lote ?? 'sin lote'} · hay {l.existencia}{l.vencimiento ? ` · vence ${fechaCorta(l.vencimiento)}` : ''}</option>)}
        </select></label>
      )}
      {f.tipo === 'Salida' && !material && <label>Para la OT<select value={f.ot_id} onChange={e => setF({ ...f, ot_id: e.target.value })}>
        <option value="">— Uso general del taller —</option>
        {ots.map(o => <option key={o.id} value={o.id}>{o.numero}{o.matricula ? ' · ' + o.matricula : ''}</option>)}</select></label>}
      {f.tipo === 'Ajuste' && <p className="ancho muted chico">Ajuste: cantidad positiva suma, negativa resta (ej.: −2 si el conteo dio 2 menos).</p>}
      <label className="ancho">Observación{f.tipo === 'Ajuste' && ' (obligatoria)'}<input value={f.observacion} onChange={e => setF({ ...f, observacion: e.target.value })} /></label>
      <div className="ancho fila fin"><button onClick={cerrar}>Cancelar</button><button className="primario" onClick={registrar}>Registrar</button></div>
    </div>
  )
}
