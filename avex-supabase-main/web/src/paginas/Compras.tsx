import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import type { Material, Tarea } from '../lib/tipos'
import { mensajeError } from '../lib/util'
import { Aviso, Cargando } from '../componentes/comunes'
import TablaMateriales from '../componentes/TablaMateriales'

const ABIERTOS = ['A pedir', 'Pedido', 'Recibido']

export default function Compras() {
  const [materiales, setMateriales] = useState<Material[] | null>(null)
  const [tareas, setTareas] = useState<Pick<Tarea, 'id' | 'titulo' | 'ot_id'>[]>([])
  const [ots, setOts] = useState<Map<string, string>>(new Map())
  const [todos, setTodos] = useState(false)
  const [clase, setClase] = useState('')
  const [error, setError] = useState('')
  const [bajos, setBajos] = useState(0)

  const cargar = useCallback(async () => {
    let q = supabase.from('materiales').select('*').order('solicitado_en', { ascending: false })
    if (!todos) q = q.in('estado', ABIERTOS)
    const [m, o, b] = await Promise.all([q, supabase.from('ordenes_trabajo').select('id, numero, matricula'),
      supabase.from('stock_actual').select('id').eq('bajo_minimo', true)])
    setBajos(b.data?.length ?? 0)
    if (m.error || o.error) return setError(mensajeError(m.error ?? o.error))
    const lista = m.data as Material[]
    const ids = [...new Set(lista.map(x => x.tarea_id).filter(Boolean))] as string[]
    const t = ids.length ? await supabase.from('tareas').select('id, titulo, ot_id').in('id', ids) : { data: [] }
    setTareas((t.data ?? []) as Pick<Tarea, 'id' | 'titulo' | 'ot_id'>[])
    setOts(new Map((o.data ?? []).map(x => [x.id, x.numero + (x.matricula ? ' · ' + x.matricula : '')])))
    setMateriales(lista)
  }, [todos])
  useEffect(() => { cargar() }, [cargar])

  const visibles = useMemo(() => (materiales ?? []).filter(m => !clase || m.clase === clase), [materiales, clase])
  if (!materiales) return error ? <Aviso>{error}</Aviso> : <Cargando />
  const cuenta = (e: string) => materiales.filter(m => m.estado === e).length

  return (
    <>
      <h1>Compras</h1>
      <Aviso>{error}</Aviso>
      <div className="panel fila">
        <span className="chip" style={{ color: 'var(--red)' }}>A pedir: {cuenta('A pedir')}</span>
        <span className="chip" style={{ color: 'var(--gold)' }}>Pedidos: {cuenta('Pedido')}</span>
        <span className="chip" style={{ color: 'var(--cyan)' }}>Recibidos sin entregar: {cuenta('Recibido')}</span>
        {bajos > 0 && <Link to="/stock" className="chip" style={{ color: 'var(--red)' }}>Stock bajo mínimo: {bajos}</Link>}
        <span className="espacio" />
        <select value={clase} onChange={e => setClase(e.target.value)} aria-label="Tipo">
          <option value="">Todo</option><option>Repuesto</option><option>Consumible</option><option>Herramienta</option>
        </select>
        <label className="check"><input type="checkbox" checked={todos} onChange={e => setTodos(e.target.checked)} />Ver también entregados y cancelados</label>
      </div>
      <div className="panel">
        <TablaMateriales materiales={visibles} tareas={tareas} ots={ots} cambiado={cargar} />
      </div>
      <p className="muted chico">Lo que piden los mecánicos desde Mi trabajo entra como "A pedir". Para algo del taller sin OT (herramientas, consumibles generales), agregalo acá sin tarea.</p>
    </>
  )
}
