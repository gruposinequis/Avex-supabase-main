import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { usePerfil } from '../lib/sesion'
import type { EstadoMaterial, Material, OrigenMaterial, StockArticulo, Tarea } from '../lib/tipos'
import { ESTADOS_MATERIAL, ORIGENES } from '../lib/tipos'
import { fechaCorta, mensajeError } from '../lib/util'
import { Aviso, Dialogo } from './comunes'
import { Movimiento } from '../paginas/Stock'

/** Catálogo para autocompletar; `buscar` encuentra el artículo por lo que se escribió. */
function useCatalogo() {
  const [articulos, setArticulos] = useState<StockArticulo[]>([])
  const cargar = () => { supabase.from('stock_actual').select('*').eq('activo', true).order('descripcion').then(({ data }) => setArticulos((data ?? []) as StockArticulo[])) }
  useEffect(cargar, [])
  const etiqueta = (a: StockArticulo) => a.descripcion + (a.part_number ? ` · ${a.part_number}` : '')
  const buscar = (texto: string) => articulos.find(a => etiqueta(a).toLowerCase() === texto.trim().toLowerCase())
  return { articulos, etiqueta, buscar, recargar: cargar }
}

function ListaCatalogo({ id, cat }: { id: string; cat: ReturnType<typeof useCatalogo> }) {
  return <datalist id={id}>{cat.articulos.map(a => <option key={a.id} value={cat.etiqueta(a)}>{a.controla_stock ? `hay ${a.existencia} ${a.unidad}` : a.clase}</option>)}</datalist>
}

const COLOR: Record<EstadoMaterial, string> = {
  'A pedir': 'var(--red)', Pedido: 'var(--gold)', Recibido: 'var(--cyan)', Entregado: 'var(--green)', 'En stock': 'var(--green)', Cancelado: 'var(--muted)',
}

/** Listado de materiales de una OT o, sin otId, la lista de Compras (con columna OT). */
export default function TablaMateriales({ materiales, tareas, otId, ots, cambiado }: {
  materiales: Material[]
  tareas: Pick<Tarea, 'id' | 'titulo' | 'ot_id'>[]
  otId?: string
  ots?: Map<string, string>           // id → número, para la vista de Compras
  cambiado: () => void
}) {
  const yo = usePerfil()
  const gestiona = yo.compras
  const [error, setError] = useState('')
  const [nuevo, setNuevo] = useState({ clase: 'Repuesto', part_number: '', descripcion: '', cantidad: '1', unidad: 'u', tarea_id: '', observacion: '', origen: '', articulo_id: '' })
  const [sacando, setSacando] = useState<Material | null>(null)
  const cat = useCatalogo()
  function escribir(texto: string) {
    const a = cat.buscar(texto)
    setNuevo(a
      ? { ...nuevo, descripcion: a.descripcion, part_number: a.part_number ?? '', unidad: a.unidad, clase: a.clase, articulo_id: a.id,
          origen: a.controla_stock && a.existencia > 0 ? 'Stock' : nuevo.origen }
      : { ...nuevo, descripcion: texto, articulo_id: '' })
  }
  const titulo = (id: string | null) => tareas.find(t => t.id === id)?.titulo ?? ''

  async function cambiar(m: Material, cambios: Partial<Material>) {
    setError('')
    const { error } = await supabase.from('materiales').update({ ...cambios, version: m.version }).eq('id', m.id)
    if (error) setError(mensajeError(error)); else cambiado()
  }
  async function agregar() {
    setError('')
    if (!nuevo.descripcion.trim()) return setError('Escribí la descripción del material.')
    const { error } = await supabase.from('materiales').insert({
      ot_id: otId ?? null, tarea_id: nuevo.tarea_id || null, clase: nuevo.clase, part_number: nuevo.part_number.trim() || null,
      descripcion: nuevo.descripcion.trim(), cantidad: Number(nuevo.cantidad) || 1, unidad: nuevo.unidad.trim() || 'u',
      observacion: nuevo.observacion.trim() || null, articulo_id: nuevo.articulo_id || null, origen: nuevo.origen || null,
    })
    if (error) return setError(mensajeError(error))
    setNuevo({ ...nuevo, part_number: '', descripcion: '', cantidad: '1', observacion: '', articulo_id: '', origen: '' })
    cambiado()
  }
  async function borrar(m: Material) {
    if (!confirm('¿Borrar "' + m.descripcion + '"?')) return
    const { error } = await supabase.from('materiales').delete().eq('id', m.id)
    if (error) setError(mensajeError(error)); else cambiado()
  }

  return (
    <>
      <Aviso>{error}</Aviso>
      <div className="tabla">
        <table>
          <thead><tr>{ots && <th>OT</th>}<th>Tipo</th><th>P/N</th><th>Descripción</th><th>Cant.</th><th>Tarea</th><th>Origen</th><th>Estado</th><th>Proveedor</th><th>Llega</th><th title="S/N o lote y certificado (8130-3, Form 1, CofC)">Trazabilidad</th><th /></tr></thead>
          <tbody>
            {materiales.map(m => (
              <tr key={m.id}>
                {ots && <td>{m.ot_id ? ots.get(m.ot_id) ?? '—' : <span className="muted">taller</span>}</td>}
                <td className="chico">{m.clase}</td>
                <td>{m.part_number ?? '—'}</td>
                <td>{m.descripcion}{m.observacion && <div className="muted chico">{m.observacion}</div>}</td>
                <td>{m.cantidad} {m.unidad}</td>
                <td className="chico">{titulo(m.tarea_id) || '—'}</td>
                <td>{gestiona
                  ? <select value={m.origen ?? ''} onChange={e => cambiar(m, { origen: (e.target.value || null) as OrigenMaterial | null })} aria-label="Origen">
                      <option value="">—</option>{ORIGENES.map(o => <option key={o.valor} value={o.valor}>{o.texto}</option>)}</select>
                  : <span className="chico">{ORIGENES.find(o => o.valor === m.origen)?.texto ?? '—'}</span>}</td>
                <td>{gestiona
                  ? <select value={m.estado} style={{ color: COLOR[m.estado] }} onChange={e => cambiar(m, { estado: e.target.value as EstadoMaterial })} aria-label="Estado">
                      {ESTADOS_MATERIAL.map(x => <option key={x}>{x}</option>)}</select>
                  : <span style={{ color: COLOR[m.estado] }}>{m.estado}</span>}</td>
                <td>{gestiona
                  ? <input defaultValue={m.proveedor ?? ''} size={12} onBlur={e => e.target.value !== (m.proveedor ?? '') && cambiar(m, { proveedor: e.target.value.trim() || null })} aria-label="Proveedor" />
                  : m.proveedor ?? '—'}</td>
                <td>{gestiona
                  ? <input type="date" defaultValue={m.fecha_estimada ?? ''} onBlur={e => e.target.value !== (m.fecha_estimada ?? '') && cambiar(m, { fecha_estimada: e.target.value || null })} aria-label="Fecha de llegada" />
                  : fechaCorta(m.fecha_estimada)}</td>
                <td className="chico">{gestiona ? (
                  <div className="traza">
                    <input defaultValue={m.numero_serie ?? m.lote ?? ''} placeholder={m.clase === 'Repuesto' ? 'S/N' : 'Lote'} size={9}
                      onBlur={e => { const v = e.target.value.trim() || null; const k = m.clase === 'Repuesto' ? 'numero_serie' : 'lote'; if (v !== m[k]) cambiar(m, { [k]: v }) }} aria-label="S/N o lote" />
                    <input defaultValue={m.certificado ?? ''} placeholder="Certificado" size={11}
                      onBlur={e => { const v = e.target.value.trim() || null; if (v !== m.certificado) cambiar(m, { certificado: v }) }} aria-label="Certificado" />
                  </div>
                ) : [m.numero_serie ?? m.lote, m.certificado].filter(Boolean).join(' · ') || '—'}
                  {m.clase === 'Repuesto' && !m.certificado && (m.estado === 'Recibido' || m.estado === 'Entregado') &&
                    <div style={{ color: 'var(--gold)' }}>⚠ sin certificado</div>}
                  {m.recibido_en && <div className="muted">recibido {fechaCorta(m.recibido_en.slice(0, 10))}</div>}</td>
                <td className="fila" style={{ flexWrap: 'nowrap' }}>
                  {gestiona && m.clase !== 'Repuesto' && m.estado !== 'Entregado' && m.estado !== 'Cancelado' &&
                    <button onClick={() => setSacando(m)} title="Descontar del stock y marcar entregado">Sacar del stock</button>}
                  {yo.oficina && <button className="peligro" onClick={() => borrar(m)} aria-label="Borrar">✕</button>}</td>
              </tr>
            ))}
            {materiales.length === 0 && <tr><td colSpan={ots ? 12 : 11} className="muted">Sin materiales.</td></tr>}
          </tbody>
        </table>
      </div>
      {gestiona && (
        <div className="fila" style={{ marginTop: '.6rem', alignItems: 'flex-end' }}>
          <label>Tipo<select value={nuevo.clase} onChange={e => setNuevo({ ...nuevo, clase: e.target.value })}>
            <option>Repuesto</option><option>Consumible</option><option>Herramienta</option></select></label>
          <label>P/N<input size={10} value={nuevo.part_number} onChange={e => setNuevo({ ...nuevo, part_number: e.target.value })} /></label>
          <label>Descripción<input list="catalogo-materiales" value={nuevo.articulo_id ? cat.etiqueta(cat.articulos.find(a => a.id === nuevo.articulo_id)!) : nuevo.descripcion}
            placeholder="Escribí o elegí del stock" onChange={e => escribir(e.target.value)} /></label>
          <ListaCatalogo id="catalogo-materiales" cat={cat} />
          <label>Origen<select value={nuevo.origen} onChange={e => setNuevo({ ...nuevo, origen: e.target.value })}>
            <option value="">—</option>{ORIGENES.map(o => <option key={o.valor} value={o.valor}>{o.texto}</option>)}</select></label>
          <label>Cant.<input type="number" min={0.01} step="any" style={{ width: '5rem' }} value={nuevo.cantidad} onChange={e => setNuevo({ ...nuevo, cantidad: e.target.value })} /></label>
          <label>Unidad<input size={3} value={nuevo.unidad} onChange={e => setNuevo({ ...nuevo, unidad: e.target.value })} /></label>
          {tareas.length > 0 && <label>Tarea<select value={nuevo.tarea_id} onChange={e => setNuevo({ ...nuevo, tarea_id: e.target.value })}>
            <option value="">—</option>{tareas.filter(t => !otId || t.ot_id === otId).map(t => <option key={t.id} value={t.id}>{t.titulo}</option>)}</select></label>}
          <button className="primario" onClick={agregar}>Agregar</button>
        </div>
      )}
      {sacando && <Dialogo titulo="Sacar del stock" cerrar={() => setSacando(null)} chico>
        <Movimiento articulos={cat.articulos.filter(a => a.controla_stock)} material={sacando} ots={[]}
          cerrar={() => setSacando(null)} hecho={() => { setSacando(null); cat.recargar(); cambiado() }} />
      </Dialogo>}
    </>
  )
}

/** Pedido rápido desde Mi trabajo: lo ve Compras como "A pedir". */
export function PedirMaterial({ tarea, cerrar, pedido }: { tarea: { id: string; titulo: string }; cerrar: () => void; pedido: () => void }) {
  const [v, setV] = useState({ clase: 'Consumible', descripcion: '', cantidad: '1', part_number: '', articulo_id: '' })
  const [error, setError] = useState('')
  const cat = useCatalogo()
  function escribir(texto: string) {
    const a = cat.buscar(texto)
    setV(a ? { ...v, descripcion: a.descripcion, part_number: a.part_number ?? '', clase: a.clase, articulo_id: a.id } : { ...v, descripcion: texto, articulo_id: '' })
  }
  async function pedir() {
    if (!v.descripcion.trim()) return setError('¿Qué necesitás?')
    const { error } = await supabase.from('materiales').insert({ tarea_id: tarea.id, clase: v.clase, descripcion: v.descripcion.trim(),
      cantidad: Number(v.cantidad) || 1, part_number: v.part_number.trim() || null, articulo_id: v.articulo_id || null })
    if (error) return setError(mensajeError(error))
    pedido()
  }
  return (
    <div className="campos">
      <Aviso>{error}</Aviso>
      <p className="ancho muted chico">Para: {tarea.titulo}</p>
      <label>Tipo<select value={v.clase} onChange={e => setV({ ...v, clase: e.target.value })}>
        <option>Consumible</option><option>Repuesto</option><option>Herramienta</option></select></label>
      <label>Cantidad<input type="number" min={0.01} step="any" value={v.cantidad} onChange={e => setV({ ...v, cantidad: e.target.value })} /></label>
      <label className="ancho">Qué necesitás<input list="catalogo-pedido" autoFocus
        value={v.articulo_id ? cat.etiqueta(cat.articulos.find(a => a.id === v.articulo_id)!) : v.descripcion} onChange={e => escribir(e.target.value)} /></label>
      <ListaCatalogo id="catalogo-pedido" cat={cat} />
      <label className="ancho">P/N (si lo sabés)<input value={v.part_number} onChange={e => setV({ ...v, part_number: e.target.value })} /></label>
      <div className="ancho fila fin"><button onClick={cerrar}>Cancelar</button><button className="primario" onClick={pedir}>Pedir</button></div>
    </div>
  )
}
