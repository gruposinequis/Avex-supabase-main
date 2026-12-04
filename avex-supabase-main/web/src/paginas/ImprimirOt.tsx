import { useEffect, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import type { Aeronave, Cliente, Componente, Material, OrdenTrabajo, OtComponente, Persona, Taller, Tarea } from '../lib/tipos'
import { TALLER } from '../lib/taller'
import { fechaCorta, horasDecimales, mensajeError } from '../lib/util'
import { Qr } from '../componentes/comunes'

type Datos = {
  ot: OrdenTrabajo; nave: Aeronave | null; propietario: Cliente | null; explotador: Cliente | null
  comps: Componente[]; otComps: OtComponente[]; tareas: Tarea[]; talleres: Taller[]; materiales: Material[]
  personas: Persona[]; mh: Map<string, number>
}
const POR_HOJA = 8

/** Paquete de la OT para imprimir o guardar como PDF (Ctrl+P → Guardar como PDF). */
export default function ImprimirOt() {
  const { id } = useParams()
  const [d, setD] = useState<Datos | null>(null)
  const [error, setError] = useState('')
  const [hojas, setHojas] = useState({ a: true, b: true, c: true, m: true })
  const [completar, setCompletar] = useState(false)

  useEffect(() => {
    (async () => {
      const o = await supabase.from('ordenes_trabajo').select('*').eq('id', id!).maybeSingle()
      if (o.error || !o.data) return setError(o.error ? mensajeError(o.error) : 'No existe esa OT.')
      const ot = o.data as OrdenTrabajo
      const nave = ot.matricula ? (await supabase.from('aeronaves').select('*').eq('matricula', ot.matricula).maybeSingle()).data as Aeronave | null : null
      const ids = [ot.cliente_id, nave?.explotador_id].filter(Boolean) as string[]
      const [cl, comps, otc, tareas, tal, mats, pers] = await Promise.all([
        ids.length ? supabase.from('clientes').select('*').in('id', ids) : Promise.resolve({ data: [], error: null }),
        ot.matricula ? supabase.from('componentes').select('*').eq('matricula', ot.matricula).order('clase').order('posicion') : Promise.resolve({ data: [], error: null }),
        supabase.from('ot_componentes').select('*').eq('ot_id', ot.id),
        supabase.from('tareas').select('*').eq('ot_id', ot.id).order('item', { nullsFirst: false }).order('programado_inicio'),
        supabase.from('talleres_terceros').select('*'),
        supabase.from('materiales').select('*').eq('ot_id', ot.id).neq('estado', 'Cancelado').order('solicitado_en'),
        supabase.from('personas').select('*'),
      ])
      const err = [cl, comps, otc, tareas, tal, mats, pers].map(r => r.error).find(Boolean)
      if (err) return setError(mensajeError(err))
      const lista = tareas.data as Tarea[]
      const h = lista.length ? await supabase.from('horas_tarea').select('*').in('tarea_id', lista.map(t => t.id)) : { data: [] }
      const clientes = cl.data as Cliente[]
      setD({
        ot, nave, propietario: clientes.find(c => c.id === ot.cliente_id) ?? null,
        explotador: clientes.find(c => c.id === nave?.explotador_id) ?? null,
        comps: comps.data as Componente[], otComps: otc.data as OtComponente[], tareas: lista,
        talleres: tal.data as Taller[], materiales: mats.data as Material[], personas: pers.data as Persona[],
        mh: new Map(((h.data ?? []) as { tarea_id: string; mh_real: number }[]).map(x => [x.tarea_id, Number(x.mh_real)])),
      })
      document.title = `OT ${ot.numero}${ot.matricula ? ' ' + ot.matricula : ''}`
    })()
    return () => { document.title = 'AVEX · Taller' }
  }, [id])

  if (error) return <div className="centro"><p className="aviso error">{error}</p></div>
  if (!d) return <div className="centro"><p className="muted">Armando el paquete…</p></div>

  const propias = d.tareas.filter(t => !t.terceros)
  const terceros = d.tareas.filter(t => t.terceros)
  const grupos = <T,>(xs: T[], n: number) => xs.length ? Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n)) : [[]]

  return (
    <div className="impresion">
      <div className="herramientas">
        <Link to={`/ot/${d.ot.id}`}>← Volver a la OT</Link>
        {([['a', 'WO-01A'], ['b', 'WO-01B'], ['c', 'WO-01C'], ['m', 'Materiales']] as const).map(([k, n]) => (
          <label key={k} className="check"><input type="checkbox" checked={hojas[k]} onChange={e => setHojas({ ...hojas, [k]: e.target.checked })} />{n}</label>
        ))}
        <label className="check" title="Si está apagado, MH / Mech. / Insp. quedan en blanco para completar a mano">
          <input type="checkbox" checked={completar} onChange={e => setCompletar(e.target.checked)} />Completar con lo registrado</label>
        <button className="primario" onClick={() => window.print()}>Imprimir / Guardar PDF</button>
      </div>

      {hojas.a && <Wo01a d={d} />}
      {hojas.b && grupos(propias, POR_HOJA).map((g, i, todas) => <Wo01b key={'b' + i} d={d} tareas={g} hoja={i + 1} de={todas.length} completar={completar} />)}
      {hojas.c && (terceros.length > 0 || !hojas.b) && grupos(terceros, 17).map((g, i) => <Wo01c key={'c' + i} d={d} tareas={g} />)}
      {hojas.m && grupos(d.materiales, 22).map((g, i) => <HojaMateriales key={'m' + i} d={d} materiales={g} />)}
    </div>
  )
}

function Hoja({ d, titulo, children, pie }: { d: Datos; titulo: string; children: ReactNode; pie?: string }) {
  return (
    <section className="hoja">
      <div className="cab">
        <img src="/logo-avex.png" alt="AVEX Air Service" />
        <div><div className="t1">{TALLER.encabezado}</div><div className="t2">{TALLER.ubicacion}</div></div>
      </div>
      <div className="titulo"><span>{titulo}</span><span className="num">WORK ORDER Nº: {d.ot.numero}</span></div>
      {children}
      <div className="pie"><span>{TALLER.nombre} · {TALLER.razon} · {TALLER.codigo}</span><span>{pie}</span></div>
    </section>
  )
}

function FirmaCliente({ d }: { d: Datos }) {
  return (
    <div className="firmas">
      <div>Signature of Owner/Operator (or designated responsible):<div className="linea" />Printed name: {d.propietario?.responsable ?? ''}</div>
      <div>Approval Maintenance Manager (or designated responsible)<div className="linea" />Signature &amp; Stamp</div>
    </div>
  )
}

function Avion({ d }: { d: Datos }) {
  return (
    <table>
      <tbody>
        <tr><td className="etq">Registration:</td><td>{d.ot.matricula}</td><td className="etq">S/N:</td><td>{d.nave?.numero_serie ?? ''}</td></tr>
        <tr><td className="etq">Brand:</td><td>{d.nave?.marca ?? ''}</td><td className="etq">Model:</td><td>{d.nave?.modelo ?? ''}</td></tr>
      </tbody>
    </table>
  )
}

function Wo01a({ d }: { d: Datos }) {
  const { ot, nave, propietario, explotador } = d
  const op = explotador ?? propietario
  const horas = (c: Componente) => d.otComps.find(x => x.componente_id === c.id)
  const motores = d.comps.filter(c => c.clase === 'motor')
  const helices = d.comps.filter(c => c.clase === 'helice')
  const bloque = (lista: Componente[], titulo: string, nombre: string) => (
    <>
      <div className="seccion">{titulo}</div>
      <table>
        <tbody>
          <tr><td className="etq">Brand:</td><td colSpan={3}>{lista[0]?.marca ?? '-'}</td><td className="etq">T.C. Nº:</td><td>{lista[0]?.cert_tipo ?? '-'}</td></tr>
          {(lista.length ? lista : [null]).map((c, i) => (
            <tr key={i}>
              <td className="etq">{nombre} # {c?.posicion ?? 1}</td>
              <td className="etq">Model:</td><td>{c?.modelo ?? '-'}</td>
              <td className="etq">S/N:</td><td>{c?.numero_serie ?? '-'}</td>
              <td>T.T. (hs): {c ? horas(c)?.horas_totales ?? '' : '-'} · SMOH: {c ? horas(c)?.desde_overhaul ?? '---' : '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
  return (
    <Hoja d={d} titulo="WORK ORDER" pie="WO-01A">
      <div className="seccion">AIRCRAFT INFORMATION</div>
      <table>
        <tbody>
          <tr><td className="etq">Registration:</td><td>{ot.matricula}</td><td className="etq">T.C. Nº:</td><td>{nave?.cert_tipo ?? ''}</td></tr>
          <tr><td className="etq">Brand:</td><td>{nave?.marca ?? ''}</td><td className="etq">Model:</td><td>{nave?.modelo ?? ''}</td></tr>
          <tr><td className="etq">S/N:</td><td>{nave?.numero_serie ?? ''}</td><td className="etq">T.T. (hs):</td><td>{ot.horas_totales ?? ''} {ot.ciclos_totales != null && <>· Cycles: {ot.ciclos_totales}</>}</td></tr>
        </tbody>
      </table>
      {bloque(motores, 'ENGINES', 'Engine')}
      {bloque(helices, 'PROPELLERS', 'Propeller')}
      <div className="seccion">OWNER / OPERATOR</div>
      <table>
        <tbody>
          <tr><td className="etq">Owner/Operator:</td><td>{op?.razon_social ?? op?.nombre ?? ''}</td><td className="etq">Contact:</td><td>{op?.responsable ?? ''}</td></tr>
          <tr><td className="etq">Trading Name:</td><td>{op?.nombre ?? ''}</td><td className="etq">Telephone:</td><td>{op?.telefono ?? ''}</td></tr>
          <tr><td className="etq">AOC (CESA) Nbr.:</td><td>{op?.cesa ?? ''}</td><td className="etq">Email:</td><td>{op?.email ?? ''}</td></tr>
          <tr><td className="etq">Actual Date IN:</td><td>{fechaCorta(ot.fecha_entrada)}</td><td className="etq">Estimated Date OUT:</td><td>{fechaCorta(ot.fecha_salida_estimada)}</td></tr>
        </tbody>
      </table>
      {ot.descripcion && <p style={{ marginTop: '3mm' }}><strong>Scope:</strong> {ot.descripcion}{ot.intervalo_plan && <> · {ot.intervalo_plan}</>}</p>}
      <div className="firmas">
        <div>Signature of Owner/Operator (or designated responsible):<div className="linea" />Printed name: {propietario?.responsable ?? ''}</div>
        <div>
          <table><tbody><tr><th>INICIO</th><th>FIN</th></tr><tr><td style={{ height: '10mm' }} /><td /></tr></tbody></table>
          Approval Maintenance Manager (or designated responsible)<div className="linea" />Signature &amp; Stamp
        </div>
      </div>
      <p className="nota">{TALLER.notaWo01a}</p>
    </Hoja>
  )
}

function Wo01b({ d, tareas, hoja, de, completar }: { d: Datos; tareas: Tarea[]; hoja: number; de: number; completar: boolean }) {
  const nombre = (id: string | null) => d.personas.find(p => p.id === id)?.nombre ?? ''
  const iniciales = (n: string) => n.split(/\s+/).map(x => x[0]).join('').toUpperCase()
  return (
    <Hoja d={d} titulo="WORK PACKAGE LIST // SCHEDULED" pie={`WO-01B · ${hoja} / ${de}`}>
      <Avion d={d} />
      <table style={{ marginTop: '3mm' }}>
        <thead><tr><th style={{ width: '7mm' }}>#</th><th style={{ width: '19mm' }}>QR</th><th>DESCRIPTION OF TASKS</th><th style={{ width: '12mm' }}>IN</th>
          <th style={{ width: '11mm' }}>MH</th><th style={{ width: '13mm' }}>Mech.</th><th style={{ width: '13mm' }}>Insp.</th><th style={{ width: '12mm' }}>OUT</th></tr></thead>
        <tbody>
          {tareas.map(t => (
            <tr key={t.id}>
              <td style={{ textAlign: 'center' }}>{t.item ?? ''}</td>
              <td className="qr"><Qr texto={`${location.origin}/trabajo?tarea=${t.id}`} tamano={120} /></td>
              <td>{t.titulo}{t.referencia && <> ({t.referencia})</>}</td>
              <td />
              <td style={{ textAlign: 'center' }}>{completar && d.mh.get(t.id) ? horasDecimales(d.mh.get(t.id)!) : ''}</td>
              <td style={{ textAlign: 'center' }}>{completar && t.estado === 'Terminada' ? iniciales(nombre(t.responsable_id)) : ''}</td>
              <td style={{ textAlign: 'center' }}>{completar && t.inspeccionado_por ? iniciales(nombre(t.inspeccionado_por)) : ''}</td>
              <td />
            </tr>
          ))}
          {tareas.length === 0 && <tr><td colSpan={8} style={{ height: '20mm' }} /></tr>}
        </tbody>
      </table>
      <p className="nota">{TALLER.notaWo01b}</p>
      <p className="nota">Escaneá el QR de cada tarea con el celular para iniciar o detener el reloj de esa tarea.</p>
      <FirmaCliente d={d} />
    </Hoja>
  )
}

function Wo01c({ d, tareas }: { d: Datos; tareas: Tarea[] }) {
  const filas = [...tareas, ...Array(Math.max(0, 8 - tareas.length)).fill(null)] as (Tarea | null)[]
  return (
    <Hoja d={d} titulo="THIRD PARTY WORK PACKAGE LIST // SCHEDULED" pie="WO-01C">
      <Avion d={d} />
      <table style={{ marginTop: '3mm' }}>
        <thead><tr><th style={{ width: '8mm' }}>#</th><th>DESCRIPTION OF TASKS</th><th style={{ width: '45mm' }}>Repair Station</th><th style={{ width: '20mm' }}>Code</th></tr></thead>
        <tbody>
          {filas.map((t, i) => {
            const tal = d.talleres.find(x => x.id === t?.taller_tercero_id)
            return <tr key={i}><td style={{ textAlign: 'center' }}>{t?.item ?? i + 1}</td><td style={{ height: '7mm' }}>{t?.titulo}{t?.referencia && <> ({t.referencia})</>}</td><td>{tal?.nombre}</td><td>{tal?.codigo_anac}</td></tr>
          })}
        </tbody>
      </table>
      <FirmaCliente d={d} />
    </Hoja>
  )
}

function HojaMateriales({ d, materiales }: { d: Datos; materiales: Material[] }) {
  const filas = [...materiales, ...Array(Math.max(0, 20 - materiales.length)).fill(null)] as (Material | null)[]
  return (
    <Hoja d={d} titulo="REQUIRED MATERIALS LIST // SCHEDULED" pie="Listado de materiales">
      <Avion d={d} />
      <table style={{ marginTop: '3mm' }}>
        <thead><tr><th style={{ width: '8mm' }}>#</th><th style={{ width: '30mm' }}>P/N</th><th>DESCRIPTION OF MATERIALS</th><th style={{ width: '17mm' }}>QUANTITY</th><th style={{ width: '35mm' }}>OBSERVATION</th><th style={{ width: '20mm' }}>STATE</th></tr></thead>
        <tbody>
          {filas.map((m, i) => (
            <tr key={i}><td style={{ textAlign: 'center' }}>{i + 1}</td><td style={{ height: '6mm' }}>{m?.part_number}</td><td>{m?.descripcion}</td>
              <td style={{ textAlign: 'center' }}>{m ? `${m.cantidad} ${m.unidad}` : ''}</td><td>{m?.observacion}</td><td>{m?.estado}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="firmas" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
        <div>Recibe:<div className="linea" />Signature</div><div>Entrega:<div className="linea" />Signature</div><div>Observaciones:<div className="linea" /></div>
      </div>
    </Hoja>
  )
}
