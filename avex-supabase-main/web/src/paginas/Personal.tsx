import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { usePerfil } from '../lib/sesion'
import type { Legajo, Persona } from '../lib/tipos'
import { fechaCorta, hoy, mensajeError, sumarDias } from '../lib/util'
import { Aviso, Cargando, Dialogo } from '../componentes/comunes'

type Documento = { id: string; categoria: string; titulo: string; nombre_archivo: string; ruta_storage: string; subido_en: string }
const PERMISOS: [keyof Persona, string][] = [['puede_trabajo', 'Mi trabajo'], ['puede_oficina', 'Oficina técnica'], ['es_rt', 'RT'],
  ['es_inspector', 'Inspector'], ['puede_compras', 'Compras'], ['puede_tv', 'TV'], ['es_admin', 'Admin']]

export default function Personal() {
  const [personas, setPersonas] = useState<Persona[] | null>(null)
  const [legajos, setLegajos] = useState<Map<string, Legajo>>(new Map())
  const [error, setError] = useState('')
  const [editando, setEditando] = useState<Persona | 'nueva' | null>(null)

  const cargar = useCallback(async () => {
    const [p, l] = await Promise.all([
      supabase.from('personas').select('*').order('activo', { ascending: false }).order('nombre'),
      supabase.from('legajos').select('*'),
    ])
    const err = p.error ?? l.error
    if (err) return setError(mensajeError(err))
    setPersonas(p.data as Persona[])
    setLegajos(new Map((l.data as Legajo[]).map(x => [x.persona_id, x])))
  }, [])
  useEffect(() => { cargar() }, [cargar])

  if (!personas) return error ? <Aviso>{error}</Aviso> : <Cargando />
  const pronto = sumarDias(hoy(), 30)

  return (
    <>
      <div className="fila" style={{ marginBottom: '.75rem' }}>
        <h1 className="espacio" style={{ margin: 0 }}>Personal</h1>
        <button className="primario" onClick={() => setEditando('nueva')}>Nueva persona</button>
      </div>
      <Aviso>{error}</Aviso>
      <div className="panel tabla">
        <table>
          <thead><tr><th>Nombre</th><th>Correo</th><th>Permisos</th><th>CMA vence</th><th>Licencias</th></tr></thead>
          <tbody>
            {personas.map(p => {
              const l = legajos.get(p.id)
              const cma = l?.cma_vence
              return (
                <tr key={p.id} className="clic" onClick={() => setEditando(p)} style={p.activo ? undefined : { opacity: .5 }}>
                  <td>{p.nombre}{!p.activo && <span className="muted chico"> (inactiva)</span>}</td>
                  <td className="chico">{p.email}</td>
                  <td className="chico">{PERMISOS.filter(([k]) => p[k]).map(([, n]) => n).join(', ') || '—'}</td>
                  <td style={cma && cma < hoy() ? { color: 'var(--red)' } : cma && cma <= pronto ? { color: 'var(--gold)' } : undefined}>{fechaCorta(cma)}</td>
                  <td>{l?.licencias.join(', ') || '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {editando && <EditorPersona persona={editando === 'nueva' ? null : editando}
        legajo={editando === 'nueva' ? undefined : legajos.get(editando.id)}
        cerrar={() => setEditando(null)} guardado={() => { setEditando(null); cargar() }} />}
    </>
  )
}

function EditorPersona({ persona, legajo, cerrar, guardado }: {
  persona: Persona | null; legajo: Legajo | undefined; cerrar: () => void; guardado: () => void
}) {
  const yo = usePerfil()
  const [p, setP] = useState<Partial<Persona>>(() => persona ?? { nombre: '', email: '', activo: true, puede_trabajo: true, puede_oficina: false, puede_tv: false, es_admin: false, es_rt: false, es_inspector: false, puede_compras: false })
  const [l, setL] = useState<Partial<Legajo>>(() => legajo ?? { dni: '', cuil: '', domicilio: '', telefono: '', cma_vence: null, licencias: [] })
  const [docs, setDocs] = useState<Documento[]>([])
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)

  const cargarDocs = useCallback(async () => {
    if (!persona) return
    const { data } = await supabase.from('legajo_documentos').select('*').eq('persona_id', persona.id).order('subido_en', { ascending: false })
    setDocs((data ?? []) as Documento[])
  }, [persona])
  useEffect(() => { cargarDocs() }, [cargarDocs])

  async function guardar() {
    setError('')
    if (!p.nombre?.trim() || !p.email?.trim()) return setError('Completá nombre y correo.')
    if (persona?.id === yo.id && (!p.es_admin || !p.activo)) return setError('No podés quitarte el acceso de administrador a vos misma/o.')
    setOcupado(true)
    const datos = { nombre: p.nombre.trim(), email: p.email.trim().toLowerCase(), activo: !!p.activo,
      puede_trabajo: !!p.puede_trabajo, puede_oficina: !!p.puede_oficina, puede_tv: !!p.puede_tv, es_admin: !!p.es_admin,
      es_rt: !!p.es_rt, es_inspector: !!p.es_inspector, puede_compras: !!p.puede_compras }
    let id = persona?.id
    if (persona) {
      const { error } = await supabase.from('personas').update({ ...datos, version: persona.version }).eq('id', persona.id)
      if (error) { setOcupado(false); return setError(mensajeError(error)) }
    } else {
      const { data, error } = await supabase.from('personas').insert(datos).select('id').single()
      if (error) { setOcupado(false); return setError(mensajeError(error)) }
      id = data.id
    }
    const leg = { dni: l.dni || null, cuil: l.cuil || null, domicilio: l.domicilio || null, telefono: l.telefono || null,
      cma_vence: l.cma_vence || null, licencias: l.licencias ?? [] }
    const r = legajo
      ? await supabase.from('legajos').update({ ...leg, version: legajo.version }).eq('persona_id', id!)
      : await supabase.from('legajos').insert({ ...leg, persona_id: id })
    setOcupado(false)
    if (r.error) return setError('Se guardó la persona pero no el legajo: ' + mensajeError(r.error))
    guardado()
  }

  async function subir(archivo: File, categoria: string) {
    if (!persona) return
    if (!['application/pdf', 'image/png', 'image/jpeg'].includes(archivo.type)) return setError('Sólo PDF, PNG o JPG.')
    if (archivo.size > 10 * 1024 * 1024) return setError('El archivo supera 10 MB.')
    setOcupado(true); setError('')
    const nombre = archivo.name.replace(/[^\w.\-]+/g, '_').slice(-120)
    const ruta = `${persona.id}/${crypto.randomUUID()}-${nombre}`
    const s = await supabase.storage.from('legajos').upload(ruta, archivo, { contentType: archivo.type })
    if (s.error) { setOcupado(false); return setError(mensajeError(s.error)) }
    const { error } = await supabase.from('legajo_documentos').insert({
      persona_id: persona.id, categoria, titulo: archivo.name.slice(0, 180), nombre_archivo: nombre, ruta_storage: ruta, mime: archivo.type, subido_por: yo.id,
    })
    setOcupado(false)
    if (error) { await supabase.storage.from('legajos').remove([ruta]); return setError(mensajeError(error)) }
    cargarDocs()
  }

  async function abrir(d: Documento) {
    if (d.ruta_storage.startsWith('drive:')) return window.open('https://drive.google.com/file/d/' + d.ruta_storage.slice(6) + '/view', '_blank', 'noopener')
    const { data, error } = await supabase.storage.from('legajos').createSignedUrl(d.ruta_storage, 120)
    if (error) return setError(mensajeError(error))
    window.open(data.signedUrl, '_blank', 'noopener')
  }

  async function borrarDoc(d: Documento) {
    if (!confirm('¿Borrar "' + d.titulo + '"?')) return
    const { error } = await supabase.from('legajo_documentos').delete().eq('id', d.id)
    if (error) return setError(mensajeError(error))
    if (!d.ruta_storage.startsWith('drive:')) await supabase.storage.from('legajos').remove([d.ruta_storage])
    cargarDocs()
  }

  const lic = (x: string) => l.licencias?.includes(x)
  return (
    <Dialogo titulo={persona ? persona.nombre : 'Nueva persona'} cerrar={cerrar}>
      <Aviso>{error}</Aviso>
      <div className="campos">
        <label>Nombre<input value={p.nombre ?? ''} maxLength={100} onChange={e => setP({ ...p, nombre: e.target.value })} /></label>
        <label>Correo de Google<input type="email" value={p.email ?? ''} onChange={e => setP({ ...p, email: e.target.value })} /></label>
        <div className="ancho fila">
          <label className="check"><input type="checkbox" checked={!!p.activo} onChange={e => setP({ ...p, activo: e.target.checked })} />Activa</label>
          {PERMISOS.map(([k, n]) => (
            <label key={k} className="check"><input type="checkbox" checked={!!p[k]} onChange={e => setP({ ...p, [k]: e.target.checked })} />{n}</label>
          ))}
        </div>
      </div>
      <h3 style={{ marginTop: '1rem' }}>Legajo <span className="muted chico">(sólo administración)</span></h3>
      <div className="campos">
        <label>DNI<input value={l.dni ?? ''} onChange={e => setL({ ...l, dni: e.target.value })} /></label>
        <label>CUIL<input value={l.cuil ?? ''} onChange={e => setL({ ...l, cuil: e.target.value })} /></label>
        <label>Teléfono<input value={l.telefono ?? ''} onChange={e => setL({ ...l, telefono: e.target.value })} /></label>
        <label>CMA vence<input type="date" value={l.cma_vence ?? ''} onChange={e => setL({ ...l, cma_vence: e.target.value || null })} /></label>
        <label className="ancho">Domicilio<input value={l.domicilio ?? ''} onChange={e => setL({ ...l, domicilio: e.target.value })} /></label>
        <div className="ancho fila"><span className="muted chico">Licencias:</span>
          {['A', 'B', 'C'].map(x => (
            <label key={x} className="check"><input type="checkbox" checked={!!lic(x)}
              onChange={e => setL({ ...l, licencias: e.target.checked ? [...(l.licencias ?? []), x].sort() : (l.licencias ?? []).filter(y => y !== x) })} />{x}</label>
          ))}
        </div>
      </div>
      {persona && (
        <>
          <h3 style={{ marginTop: '1rem' }}>Documentos</h3>
          {docs.length === 0 && <p className="muted chico">Sin documentos.</p>}
          {docs.map(d => (
            <div key={d.id} className="fila chico" style={{ marginBottom: '.3rem' }}>
              <span className="chip">{d.categoria}</span>
              <button className="enlace" onClick={() => abrir(d)}>{d.titulo}</button>
              {d.ruta_storage.startsWith('drive:') && <span className="muted">(en Drive)</span>}
              <span className="espacio" />
              <span className="muted">{fechaCorta(d.subido_en.slice(0, 10))}</span>
              <button className="peligro" onClick={() => borrarDoc(d)}>Borrar</button>
            </div>
          ))}
          <SubirDocumento subir={subir} ocupado={ocupado} />
        </>
      )}
      <div className="fila fin" style={{ marginTop: '1rem' }}>
        <button onClick={cerrar}>Cancelar</button>
        <button className="primario" onClick={guardar} disabled={ocupado}>Guardar</button>
      </div>
    </Dialogo>
  )
}

function SubirDocumento({ subir, ocupado }: { subir: (f: File, c: string) => void; ocupado: boolean }) {
  const [categoria, setCategoria] = useState('CMA')
  return (
    <div className="fila" style={{ marginTop: '.5rem' }}>
      <select value={categoria} onChange={e => setCategoria(e.target.value)} aria-label="Categoría">
        {['CMA', 'licencia', 'curso', 'DNI', 'foto'].map(c => <option key={c}>{c}</option>)}
      </select>
      <input type="file" accept="application/pdf,image/png,image/jpeg" disabled={ocupado}
        onChange={e => { const f = e.target.files?.[0]; if (f) subir(f, categoria); e.target.value = '' }} />
    </div>
  )
}
