import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Actividad, Tarea } from '../lib/tipos'
import { duracion, hoy, mensajeError, sumarDias } from '../lib/util'
import { Qr } from '../componentes/comunes'
import Gantt from '../componentes/Gantt'

type Fila = Tarea & { ordenes_trabajo: { numero: string; matricula: string | null } | null }

/** Pantalla del hangar: QR para fichar, quién está, y el Gantt de las próximas 3 semanas por OT. */
export default function Tv() {
  const [codigo, setCodigo] = useState('')
  const [actividad, setActividad] = useState<Actividad[]>([])
  const [tareas, setTareas] = useState<Fila[]>([])
  const [nombres, setNombres] = useState<Map<string, string>>(new Map())
  const [error, setError] = useState('')
  const [ahora, setAhora] = useState(Date.now())
  const caja = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let vigente = true
    let espera: ReturnType<typeof setTimeout>
    async function renovar() {
      const { data, error } = await supabase.rpc('qr_presencia')
      if (!vigente) return
      if (error) { setError(mensajeError(error)); espera = setTimeout(renovar, 15000); return }
      setError('')
      setCodigo((data as { codigo: string }).codigo)
      espera = setTimeout(renovar, 150000)   // el código vale 180 s
    }
    renovar()
    return () => { vigente = false; clearTimeout(espera) }
  }, [])

  useEffect(() => {
    async function cargar() {
      const d = hoy()
      const [a, t, p] = await Promise.all([
        supabase.from('actividad_actual').select('*').order('nombre'),
        supabase.from('tareas').select('*, ordenes_trabajo(numero, matricula)')
          .neq('estado', 'Terminada').gte('programado_fin', sumarDias(d, -1)).lte('programado_inicio', sumarDias(d, 20)),
        supabase.from('personas').select('id, nombre'),
      ])
      if (a.data) setActividad(a.data as Actividad[])
      if (t.data) setTareas(t.data as Fila[])
      if (p.data) setNombres(new Map(p.data.map(x => [x.id, x.nombre])))
      setAhora(Date.now())
    }
    cargar()
    const i = setInterval(cargar, 30000)
    return () => clearInterval(i)
  }, [])

  // Si el Gantt no entra en la pantalla, baja solo despacio y vuelve arriba.
  useEffect(() => {
    let pausa = 0
    const i = setInterval(() => {
      const c = caja.current
      if (!c || c.scrollHeight <= c.clientHeight + 4) return
      if (pausa > 0) { pausa--; return }
      if (c.scrollTop + c.clientHeight >= c.scrollHeight - 2) { c.scrollTop = 0; pausa = 80; return }
      c.scrollTop += 1
    }, 60)
    return () => clearInterval(i)
  }, [])

  const presentes = actividad.filter(a => a.presencia !== 'fuera')
  const url = codigo ? `${location.origin}/trabajo?scan=${encodeURIComponent(codigo)}` : ''

  return (
    <div className="tv">
      <aside>
        <img src="/logo-avex.png" alt="AVEX Air Service" className="tv-logo" />
        <h2>Fichá acá</h2>
        {error && <p className="aviso error">{error}</p>}
        {url && <div className="qr"><Qr texto={url} tamano={500} /></div>}
        <p className="muted chico">Escaneá con el celular para entrada, break o salida. El código cambia solo.</p>
        <h2>En el taller ({presentes.length})</h2>
        {presentes.length === 0 && <p className="muted">Nadie fichó todavía.</p>}
        {presentes.map(a => (
          <div key={a.persona_id} style={{ marginBottom: '.5rem' }}>
            <div className="persona"><strong>{a.nombre}</strong> <span className={'chip p-' + a.presencia}>{a.presencia === 'break' ? 'break' : 'dentro'}</span></div>
            {a.tareas_abiertas.map(t => (
              <div key={t.tarea_id} className="muted chico">↳ {t.titulo}{t.ot && ` · ${t.ot}`} · {duracion((ahora - Date.parse(t.desde)) / 1000)}</div>
            ))}
          </div>
        ))}
      </aside>
      <main className="tv-gantt" ref={caja}>
        <Gantt tareas={tareas} nombres={nombres} tv />
      </main>
    </div>
  )
}
