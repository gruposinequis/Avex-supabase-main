import { useEffect, useState, type ReactNode } from 'react'
import QRCode from 'qrcode'
import type { EstadoTarea } from '../lib/tipos'

export function Dialogo({ titulo, children, cerrar, chico }: { titulo: string; children: ReactNode; cerrar: () => void; chico?: boolean }) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') cerrar() }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [cerrar])
  return (
    <div className="fondo" onMouseDown={e => { if (e.target === e.currentTarget) cerrar() }}>
      <div className={'dialogo' + (chico ? ' chico' : '')} role="dialog" aria-modal="true" aria-label={titulo}>
        <div className="fila"><h2 className="espacio">{titulo}</h2><button onClick={cerrar} aria-label="Cerrar">✕</button></div>
        {children}
      </div>
    </div>
  )
}

export function Aviso({ tipo = 'error', children }: { tipo?: 'error' | 'ok' | 'atencion'; children: ReactNode }) {
  if (!children) return null
  return <div className={'aviso ' + tipo} role={tipo === 'error' ? 'alert' : 'status'}>{children}</div>
}

export function Estado({ estado }: { estado: EstadoTarea }) {
  return <span className={'chip e-' + estado}>{estado}</span>
}

export function Qr({ texto, tamano = 320 }: { texto: string; tamano?: number }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let vigente = true
    QRCode.toDataURL(texto, { width: tamano, margin: 1, errorCorrectionLevel: 'M' })
      .then(u => { if (vigente) setSrc(u) })
    return () => { vigente = false }
  }, [texto, tamano])
  return src ? <img src={src} alt="Código QR" width={tamano} height={tamano} /> : null
}

export function Cargando({ texto = 'Cargando…' }: { texto?: string }) {
  return <p className="muted">{texto}</p>
}

/** Indicador de materiales de una tarea: sale de la lista, no de un tilde. */
export function ChipMateriales({ materiales }: { materiales?: { estado: string }[] }) {
  const vivos = (materiales ?? []).filter(m => m.estado !== 'Cancelado')
  if (!vivos.length) return null
  const apedir = vivos.filter(m => m.estado === 'A pedir').length
  const pedidos = vivos.filter(m => m.estado === 'Pedido').length
  const faltan = apedir + pedidos
  const color = apedir ? 'var(--red)' : pedidos ? 'var(--gold)' : 'var(--green)'
  const texto = faltan ? `${faltan} de ${vivos.length} sin llegar` : `${vivos.length} listo${vivos.length > 1 ? 's' : ''}`
  return <span className="chip chico chip-mat" style={{ color }} title={`Materiales: ${apedir} a pedir, ${pedidos} pedidos, ${vivos.length - faltan} recibidos o entregados`}>🔧 {texto}</span>
}

/** Barra de avance de la tarea (terminada = 100 %). */
export function Progreso({ avance, estado }: { avance: number | null; estado: EstadoTarea }) {
  const v = estado === 'Terminada' ? 100 : Math.max(0, Math.min(100, Number(avance) || 0))
  return (
    <div className="progreso" title={`Avance ${v} %`} role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
      <div className={'progreso-relleno ' + estado} style={{ width: v + '%' }} /><span>{v}%</span>
    </div>
  )
}
