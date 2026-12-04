// Tipos de las tablas y vistas que usa la web (ver supabase/migrations).

export type EstadoTarea = 'Programada' | 'En curso' | 'Bloqueada' | 'Terminada'
export const ESTADOS: EstadoTarea[] = ['Programada', 'En curso', 'Bloqueada', 'Terminada']

export type Perfil = {
  id: string
  nombre: string
  email: string
  oficina: boolean
  tv: boolean
  trabajo: boolean
  admin: boolean
  rt: boolean
  inspector: boolean
  compras: boolean
}

export type Persona = {
  id: string
  nombre: string
  email: string
  activo: boolean
  puede_oficina: boolean
  puede_tv: boolean
  puede_trabajo: boolean
  es_admin: boolean
  es_rt: boolean
  es_inspector: boolean
  puede_compras: boolean
  version: number
}

export type Legajo = {
  persona_id: string
  dni: string | null
  cuil: string | null
  domicilio: string | null
  telefono: string | null
  cma_vence: string | null
  licencias: string[]
  version: number
}

export type Cliente = {
  id: string; codigo: number; nombre: string
  razon_social: string | null; cuit: string | null; responsable: string | null; telefono: string | null
  email: string | null; direccion: string | null; cesa: string | null
}
export type Aeronave = {
  matricula: string; cliente_id: string; modelo: string | null
  tipo: string | null; marca: string | null; numero_serie: string | null; anio_fabricacion: number | null
  cert_tipo: string | null; categoria: string | null; explotador_id: string | null; notas: string | null
}
export type Componente = {
  id: string; matricula: string; clase: 'motor' | 'helice'; posicion: number
  tipo: string | null; marca: string | null; modelo: string | null; part_number: string | null
  numero_serie: string | null; anio_fabricacion: number | null; cert_tipo: string | null; tbo: string | null
}
export type Manual = { id: string; matricula: string; nombre: string; part_number: string | null; revision: string | null; fecha: string | null }
export type OtComponente = { ot_id: string; componente_id: string; horas_totales: number | null; ciclos_totales: number | null; desde_overhaul: string | null }
export type Taller = { id: string; nombre: string; codigo_anac: string | null }
export type EstadoMaterial = 'A pedir' | 'Pedido' | 'Recibido' | 'Entregado' | 'En stock' | 'Cancelado'
export const ESTADOS_MATERIAL: EstadoMaterial[] = ['A pedir', 'Pedido', 'Recibido', 'Entregado', 'En stock', 'Cancelado']
export type Material = {
  id: string; ot_id: string | null; tarea_id: string | null; clase: 'Repuesto' | 'Consumible' | 'Herramienta'
  part_number: string | null; descripcion: string; cantidad: number; unidad: string; observacion: string | null
  estado: EstadoMaterial; proveedor: string | null; fecha_estimada: string | null
  solicitado_por: string | null; solicitado_en: string; version: number
  articulo_id: string | null; origen: OrigenMaterial | null
  numero_serie: string | null; lote: string | null; certificado: string | null
  recibido_por: string | null; recibido_en: string | null
}
export type OrigenMaterial = 'Cliente' | 'Compra' | 'Stock'
export const ORIGENES: { valor: OrigenMaterial; texto: string }[] = [
  { valor: 'Cliente', texto: 'Lo trae el cliente' }, { valor: 'Compra', texto: 'Lo compra AVEX' }, { valor: 'Stock', texto: 'Del stock del taller' },
]

export type Articulo = {
  id: string; clase: Material['clase']; part_number: string | null; descripcion: string; unidad: string
  controla_stock: boolean; stock_minimo: number; ubicacion: string | null; activo: boolean; version: number
}
export type StockArticulo = Articulo & { existencia: number; bajo_minimo: boolean; proximo_vencimiento: string | null }
export type Lote = { articulo_id: string; lote: string | null; vencimiento: string | null; existencia: number }
export type MovimientoStock = {
  id: string; articulo_id: string; tipo: 'Entrada' | 'Salida' | 'Ajuste'; cantidad: number
  lote: string | null; vencimiento: string | null; origen: string | null; certificado: string | null
  ot_id: string | null; tarea_id: string | null; material_id: string | null; observacion: string | null
  registrado_por: string | null; fecha: string
}

export type OrdenTrabajo = {
  id: string
  tipo: 'cliente' | 'interna'
  numero: string
  matricula: string | null
  cliente_id: string | null
  fecha_apertura: string | null
  descripcion: string | null
  estado: 'Abierta' | 'Cerrada'
  revisar: string | null
  creado_en: string
  fecha_entrada: string | null
  fecha_salida_estimada: string | null
  fecha_salida: string | null
  horas_totales: number | null
  ciclos_totales: number | null
  intervalo_plan: string | null
  mecanico_id: string | null
  inspector_id: string | null
  oficina_id: string | null
}

export type Tarea = {
  id: string
  ot_id: string | null
  codigo: string | null
  titulo: string
  descripcion: string
  responsable_id: string | null
  responsable_texto: string | null
  estado: EstadoTarea
  motivo_bloqueo: string | null
  avance: number
  depende_de: string | null
  terceros: boolean
  requiere_materiales?: boolean   // en desuso: lo dice la lista de materiales
  programado_inicio: string | null
  programado_inicio_hora: string
  programado_fin: string | null
  programado_fin_hora: string
  presupuesto_inicio: string | null
  presupuesto_inicio_hora: string
  presupuesto_fin: string | null
  presupuesto_fin_hora: string
  dias_planificados: string[]
  inicio_real: string | null
  fin_real: string | null
  version: number
  item: number | null
  referencia: string | null
  mh_rt: number | null
  mh_oficina: number | null
  taller_tercero_id: string | null
  inspeccionado_por: string | null
  inspeccionado_en: string | null
  observacion_inspeccion: string | null
  tarea_ayudantes?: { persona_id: string }[]
  materiales?: { estado: EstadoMaterial }[]
}

export type EstadoReloj = {
  persona_id: string
  presencia: 'fuera' | 'dentro' | 'break'
  lugar: string | null
  ultimo_mov: string | null
}

export type RelojAbierto = { persona_id: string; tarea_id: string; desde_mov: string; movimientos?: { en: string } }

export type TareaQR = {
  id: string
  titulo: string
  codigo: string | null
  descripcion: string
  estado: EstadoTarea
  motivo_bloqueo: string | null
  ot: string | null
  matricula: string | null
  responsable_id: string | null
  depende_de_titulo: string | null
  depende_de_estado: EstadoTarea | null
}

export type Actividad = {
  persona_id: string
  nombre: string
  presencia: 'fuera' | 'dentro' | 'break'
  lugar: string | null
  tareas_abiertas: { tarea_id: string; titulo: string; codigo: string | null; ot: string | null; matricula: string | null; desde: string }[]
}

export type HoraDiaria = {
  persona_id: string
  nombre: string
  dia: string
  tipo: 'PRESENCIA' | 'BREAK' | 'TAREA'
  tarea_id: string | null
  tarea_titulo: string | null
  ot: string | null
  matricula: string | null
  horas: number
}
