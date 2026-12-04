import type { Perfil } from './tipos'

// "planificar": Oficina Técnica y RT (arman OT y tareas, cargan horas estimadas).
export type Permiso = 'trabajo' | 'tv' | 'oficina' | 'admin' | 'rt' | 'inspector' | 'compras' | 'planificar'

export function puede(p: Perfil, permiso: Permiso): boolean {
  return permiso === 'planificar' ? p.oficina || p.rt : !!p[permiso]
}

export const SECCIONES: { ruta: string; nombre: string; permiso: Permiso; descripcion: string }[] = [
  { ruta: '/trabajo', nombre: 'Mi trabajo', permiso: 'trabajo', descripcion: 'Fichar entrada, break y salida; iniciar y terminar tus tareas; pedir materiales.' },
  { ruta: '/oficina', nombre: 'Programación', permiso: 'planificar', descripcion: 'Tareas de todas las OT, Gantt arrastrable, reprogramar y bloquear.' },
  { ruta: '/ot', nombre: 'Órdenes de trabajo', permiso: 'planificar', descripcion: 'OT por matrícula: datos de ingreso, tareas, terceros, materiales y PDF.' },
  { ruta: '/aeronaves', nombre: 'Aeronaves', permiso: 'planificar', descripcion: 'Ficha técnica, motores, hélices, manuales y clientes.' },
  { ruta: '/inspeccion', nombre: 'Inspección', permiso: 'inspector', descripcion: 'Firmar la inspección de las tareas terminadas.' },
  { ruta: '/compras', nombre: 'Compras', permiso: 'compras', descripcion: 'Repuestos, consumibles y herramientas a pedir y por llegar.' },
  { ruta: '/stock', nombre: 'Stock', permiso: 'compras', descripcion: 'Consumibles y herramientas: existencias, lotes, vencimientos, entradas y salidas.' },
  { ruta: '/tiempos', nombre: 'Tiempos', permiso: 'oficina', descripcion: 'Horas por persona, día y tarea. Exportar a CSV.' },
  { ruta: '/personal', nombre: 'Personal', permiso: 'admin', descripcion: 'Personas, permisos y legajos.' },
  { ruta: '/tv', nombre: 'TV del hangar', permiso: 'tv', descripcion: 'QR de presencia y actividad en vivo.' },
]
