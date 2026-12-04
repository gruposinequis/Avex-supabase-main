import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { usePerfil } from '../lib/sesion'
import type { Aeronave, Cliente, Componente, Manual } from '../lib/tipos'
import { fechaCorta, mensajeError } from '../lib/util'
import { Aviso, Cargando, Dialogo } from '../componentes/comunes'

export default function Aeronaves() {
  const yo = usePerfil()
  const [naves, setNaves] = useState<Aeronave[] | null>(null)
  const [clientes, setClientes] = useState<Cliente[]>([])
  const [error, setError] = useState('')
  const [vista, setVista] = useState<'aeronaves' | 'clientes'>('aeronaves')
  const [nave, setNave] = useState<Aeronave | 'nueva' | null>(null)
  const [cliente, setCliente] = useState<Cliente | 'nuevo' | null>(null)

  const cargar = useCallback(async () => {
    const [a, c] = await Promise.all([
      supabase.from('aeronaves').select('*').order('matricula'),
      supabase.from('clientes').select('*').order('codigo'),
    ])
    const err = a.error ?? c.error
    if (err) return setError(mensajeError(err))
    setNaves(a.data as Aeronave[]); setClientes(c.data as Cliente[])
  }, [])
  useEffect(() => { cargar() }, [cargar])

  if (!naves) return error ? <Aviso>{error}</Aviso> : <Cargando />
  const nombreCliente = (id: string | null) => {
    const c = clientes.find(x => x.id === id)
    return c ? `${String(c.codigo).padStart(2, '0')} · ${c.nombre}` : '—'
  }

  return (
    <>
      <div className="fila" style={{ marginBottom: '.75rem' }}>
        <h1 className="espacio" style={{ margin: 0 }}>{vista === 'aeronaves' ? 'Aeronaves' : 'Clientes'}</h1>
        <button onClick={() => setVista(vista === 'aeronaves' ? 'clientes' : 'aeronaves')}>{vista === 'aeronaves' ? 'Ver clientes' : 'Ver aeronaves'}</button>
        {yo.oficina && <button className="primario" onClick={() => vista === 'aeronaves' ? setNave('nueva') : setCliente('nuevo')}>
          {vista === 'aeronaves' ? 'Nueva aeronave' : 'Nuevo cliente'}</button>}
      </div>
      <Aviso>{error}</Aviso>
      {vista === 'aeronaves' ? (
        <div className="panel tabla">
          <table>
            <thead><tr><th>Matrícula</th><th>Marca / modelo</th><th>Serie</th><th>Año</th><th>Propietario</th><th>Explotador</th></tr></thead>
            <tbody>
              {naves.map(a => (
                <tr key={a.matricula} className="clic" onClick={() => setNave(a)}>
                  <td><strong>{a.matricula}</strong></td>
                  <td>{[a.marca, a.modelo].filter(Boolean).join(' ') || <span className="muted">sin ficha</span>}</td>
                  <td>{a.numero_serie ?? '—'}</td><td>{a.anio_fabricacion ?? '—'}</td>
                  <td>{nombreCliente(a.cliente_id)}</td>
                  <td>{a.explotador_id ? nombreCliente(a.explotador_id) : <span className="muted">el propietario</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="panel tabla">
          <table>
            <thead><tr><th>Código</th><th>Nombre</th><th>Razón social</th><th>CUIT</th><th>Responsable</th><th>Contacto</th></tr></thead>
            <tbody>
              {clientes.map(c => (
                <tr key={c.id} className="clic" onClick={() => setCliente(c)}>
                  <td>{String(c.codigo).padStart(2, '0')}</td><td>{c.nombre}</td><td>{c.razon_social ?? '—'}</td>
                  <td>{c.cuit ?? '—'}</td><td>{c.responsable ?? '—'}</td>
                  <td className="chico">{[c.telefono, c.email].filter(Boolean).join(' · ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {nave && <EditorAeronave nave={nave === 'nueva' ? null : nave} clientes={clientes} soloVer={!yo.oficina}
        cerrar={() => setNave(null)} guardado={() => { setNave(null); cargar() }} />}
      {cliente && <EditorCliente cliente={cliente === 'nuevo' ? null : cliente} soloVer={!yo.oficina}
        cerrar={() => setCliente(null)} guardado={() => { setCliente(null); cargar() }} />}
    </>
  )
}

const POSICIONES: Record<number, string> = { 1: '# 1 (IZQ/CEN)', 2: '# 2 (DER)', 3: '# 3', 4: '# 4' }
type CompEdit = Partial<Componente> & { clase: 'motor' | 'helice'; posicion: number; borrar?: boolean }
type ManualEdit = Partial<Manual> & { clave: string; borrar?: boolean }

function EditorAeronave({ nave, clientes, soloVer, cerrar, guardado }: {
  nave: Aeronave | null; clientes: Cliente[]; soloVer: boolean; cerrar: () => void; guardado: () => void
}) {
  const [a, setA] = useState<Partial<Aeronave>>(() => nave ?? { tipo: 'AVION', categoria: 'NORMAL' })
  const [comps, setComps] = useState<CompEdit[]>([])
  const [manuales, setManuales] = useState<ManualEdit[]>([])
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    if (!nave) return
    supabase.from('componentes').select('*').eq('matricula', nave.matricula).order('clase').order('posicion')
      .then(({ data }) => setComps((data ?? []) as CompEdit[]))
    supabase.from('manuales').select('*').eq('matricula', nave.matricula).order('nombre')
      .then(({ data }) => setManuales(((data ?? []) as Manual[]).map(m => ({ ...m, clave: m.id }))))
  }, [nave])

  const t = (v: string | null | undefined) => (v ?? '').trim() || null
  const n = (v: unknown) => v === '' || v == null ? null : Number(v)

  function agregarComp(clase: 'motor' | 'helice') {
    const usadas = comps.filter(c => c.clase === clase && !c.borrar).map(c => c.posicion)
    const posicion = [1, 2, 3, 4].find(p => !usadas.includes(p))
    if (!posicion) return
    const igual = comps.find(c => c.clase === clase && !c.borrar)   // copia marca/modelo del otro motor
    setComps([...comps, { clase, posicion, tipo: igual?.tipo, marca: igual?.marca, modelo: igual?.modelo,
      part_number: igual?.part_number, cert_tipo: igual?.cert_tipo, tbo: igual?.tbo, anio_fabricacion: igual?.anio_fabricacion }])
  }

  async function guardar() {
    setError('')
    const matricula = (a.matricula ?? '').trim().toUpperCase()
    if (!matricula) return setError('Escribí la matrícula.')
    if (!a.cliente_id) return setError('Elegí el propietario.')
    setOcupado(true)
    const datos = {
      matricula, cliente_id: a.cliente_id, explotador_id: a.explotador_id || null, tipo: t(a.tipo), marca: t(a.marca),
      modelo: t(a.modelo), numero_serie: t(a.numero_serie), anio_fabricacion: n(a.anio_fabricacion),
      cert_tipo: t(a.cert_tipo), categoria: t(a.categoria), notas: t(a.notas),
    }
    const r = nave
      ? await supabase.from('aeronaves').update(datos).eq('matricula', nave.matricula)
      : await supabase.from('aeronaves').insert(datos)
    if (r.error) { setOcupado(false); return setError(mensajeError(r.error)) }
    for (const c of comps) {
      const fila = { matricula, clase: c.clase, posicion: c.posicion, tipo: t(c.tipo), marca: t(c.marca), modelo: t(c.modelo),
        part_number: t(c.part_number), numero_serie: t(c.numero_serie), anio_fabricacion: n(c.anio_fabricacion),
        cert_tipo: t(c.cert_tipo), tbo: t(c.tbo) }
      const q = c.borrar ? (c.id ? supabase.from('componentes').delete().eq('id', c.id) : null)
        : c.id ? supabase.from('componentes').update(fila).eq('id', c.id) : supabase.from('componentes').insert(fila)
      const res = q && await q
      if (res?.error) { setOcupado(false); return setError('Componente: ' + mensajeError(res.error)) }
    }
    for (const m of manuales) {
      if (!m.borrar && !t(m.nombre)) continue
      const fila = { matricula, nombre: t(m.nombre)!, part_number: t(m.part_number), revision: t(m.revision), fecha: m.fecha || null }
      const q = m.borrar ? (m.id ? supabase.from('manuales').delete().eq('id', m.id) : null)
        : m.id ? supabase.from('manuales').update(fila).eq('id', m.id) : supabase.from('manuales').insert(fila)
      const res = q && await q
      if (res?.error) { setOcupado(false); return setError('Manual: ' + mensajeError(res.error)) }
    }
    setOcupado(false)
    guardado()
  }

  const campo = (k: keyof Aeronave, etiqueta: string, extra: object = {}) => (
    <label>{etiqueta}<input value={(a[k] as string | number | null) ?? ''} disabled={soloVer} {...extra}
      onChange={e => setA({ ...a, [k]: e.target.value })} /></label>)
  const ponerComp = (i: number, k: keyof Componente, v: string) => setComps(comps.map((c, j) => j === i ? { ...c, [k]: v } : c))

  return (
    <Dialogo titulo={nave ? `Aeronave ${nave.matricula}` : 'Nueva aeronave'} cerrar={cerrar}>
      <Aviso>{error}</Aviso>
      <div className="campos">
        <label>Matrícula<input value={a.matricula ?? ''} disabled={soloVer} placeholder="LV-XXX"
          onChange={e => setA({ ...a, matricula: e.target.value.toUpperCase() })} /></label>
        <label>Propietario
          <select value={a.cliente_id ?? ''} disabled={soloVer} onChange={e => setA({ ...a, cliente_id: e.target.value })}>
            <option value="">— Elegir —</option>
            {clientes.map(c => <option key={c.id} value={c.id}>{String(c.codigo).padStart(2, '0')} · {c.nombre}</option>)}
          </select></label>
        <label>Explotador
          <select value={a.explotador_id ?? ''} disabled={soloVer} onChange={e => setA({ ...a, explotador_id: e.target.value || null })}>
            <option value="">El mismo propietario</option>
            {clientes.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select></label>
        {campo('tipo', 'Tipo')}
        {campo('marca', 'Marca')}
        {campo('modelo', 'Modelo')}
        {campo('numero_serie', 'N° de serie')}
        {campo('anio_fabricacion', 'Año de fabricación', { type: 'number', min: 1900, max: 2100 })}
        {campo('cert_tipo', 'Certificado tipo')}
        {campo('categoria', 'Categoría')}
        <label className="ancho">Notas<textarea value={a.notas ?? ''} disabled={soloVer} onChange={e => setA({ ...a, notas: e.target.value })} /></label>
      </div>

      <h3 style={{ marginTop: '1rem' }}>Motores y hélices</h3>
      {comps.length === 0 && <p className="muted chico">Sin motores cargados.</p>}
      {comps.map((c, i) => c.borrar ? null : (
        <fieldset key={i} className="panel" style={{ padding: '.6rem' }}>
          <legend className="chico" style={{ color: 'var(--gold)' }}>{c.clase === 'motor' ? 'Motor' : 'Hélice'} {POSICIONES[c.posicion]}</legend>
          <div className="campos">
            {(['tipo', 'marca', 'modelo', 'part_number', 'numero_serie', 'anio_fabricacion', 'cert_tipo', 'tbo'] as const).map(k => (
              <label key={k}>{{ tipo: 'Tipo', marca: 'Marca', modelo: 'Modelo', part_number: 'N° de parte', numero_serie: 'N° de serie',
                anio_fabricacion: 'Año', cert_tipo: 'Cert. tipo', tbo: 'TBO' }[k]}
                <input value={(c[k] as string | number | null) ?? ''} disabled={soloVer} onChange={e => ponerComp(i, k, e.target.value)} /></label>
            ))}
          </div>
          {!soloVer && <button className="peligro" onClick={() => setComps(comps.map((x, j) => j === i ? { ...x, borrar: true } : x))}>Quitar</button>}
        </fieldset>
      ))}
      {!soloVer && <div className="fila"><button onClick={() => agregarComp('motor')}>+ Motor</button><button onClick={() => agregarComp('helice')}>+ Hélice</button></div>}

      <h3 style={{ marginTop: '1rem' }}>Documentación técnica (manuales)</h3>
      <div className="tabla">
        <table>
          <thead><tr><th>Nombre</th><th>P/N</th><th>Revisión</th><th>Fecha</th><th /></tr></thead>
          <tbody>
            {manuales.map((m, i) => m.borrar ? null : (
              <tr key={m.clave}>
                <td><input value={m.nombre ?? ''} disabled={soloVer} placeholder="AIRCRAFT MAINTENANCE MANUAL" onChange={e => setManuales(manuales.map((x, j) => j === i ? { ...x, nombre: e.target.value } : x))} /></td>
                <td><input value={m.part_number ?? ''} disabled={soloVer} size={10} onChange={e => setManuales(manuales.map((x, j) => j === i ? { ...x, part_number: e.target.value } : x))} /></td>
                <td><input value={m.revision ?? ''} disabled={soloVer} size={5} onChange={e => setManuales(manuales.map((x, j) => j === i ? { ...x, revision: e.target.value } : x))} /></td>
                <td>{soloVer ? fechaCorta(m.fecha) : <input type="date" value={m.fecha ?? ''} onChange={e => setManuales(manuales.map((x, j) => j === i ? { ...x, fecha: e.target.value } : x))} />}</td>
                <td>{!soloVer && <button className="peligro" onClick={() => setManuales(manuales.map((x, j) => j === i ? { ...x, borrar: true } : x))}>✕</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!soloVer && <button onClick={() => setManuales([...manuales, { clave: crypto.randomUUID() }])}>+ Manual</button>}

      {!soloVer && <div className="fila fin" style={{ marginTop: '1rem' }}>
        <button onClick={cerrar}>Cancelar</button>
        <button className="primario" onClick={guardar} disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar'}</button>
      </div>}
    </Dialogo>
  )
}

function EditorCliente({ cliente, soloVer, cerrar, guardado }: { cliente: Cliente | null; soloVer: boolean; cerrar: () => void; guardado: () => void }) {
  const [c, setC] = useState<Partial<Cliente>>(() => cliente ?? {})
  const [error, setError] = useState('')
  async function guardar() {
    if (!c.codigo || !c.nombre?.trim()) return setError('Completá código y nombre.')
    const t = (v: string | null | undefined) => (v ?? '').trim() || null
    const datos = { codigo: Number(c.codigo), nombre: c.nombre.trim(), razon_social: t(c.razon_social), cuit: t(c.cuit),
      responsable: t(c.responsable), telefono: t(c.telefono), email: t(c.email), direccion: t(c.direccion), cesa: t(c.cesa) }
    const r = cliente ? await supabase.from('clientes').update(datos).eq('id', cliente.id) : await supabase.from('clientes').insert(datos)
    if (r.error) return setError(mensajeError(r.error))
    guardado()
  }
  const campo = (k: keyof Cliente, etiqueta: string, extra: object = {}) => (
    <label>{etiqueta}<input value={(c[k] as string | number | null) ?? ''} disabled={soloVer || (k === 'codigo' && !!cliente)} {...extra}
      onChange={e => setC({ ...c, [k]: e.target.value })} /></label>)
  return (
    <Dialogo chico titulo={cliente ? cliente.nombre : 'Nuevo cliente'} cerrar={cerrar}>
      <Aviso>{error}</Aviso>
      <div className="campos">
        {campo('codigo', 'Código (2 dígitos de la OT)', { type: 'number', min: 1, max: 99 })}
        {campo('nombre', 'Nombre corto')}
        {campo('razon_social', 'Razón social')}
        {campo('cuit', 'CUIT')}
        {campo('responsable', 'Responsable (firma la OT)')}
        {campo('telefono', 'Teléfono')}
        {campo('email', 'Email')}
        {campo('cesa', 'AOC / CESA N°')}
        <label className="ancho">Dirección<input value={c.direccion ?? ''} disabled={soloVer} onChange={e => setC({ ...c, direccion: e.target.value })} /></label>
      </div>
      {cliente && <p className="muted chico">El código no se cambia: ya está en los números de OT emitidos.</p>}
      {!soloVer && <div className="fila fin"><button onClick={cerrar}>Cancelar</button><button className="primario" onClick={guardar}>Guardar</button></div>}
    </Dialogo>
  )
}
