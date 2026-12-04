// Prueba de humo: recorre todas las páginas en Chromium con la API de Supabase simulada.
// Uso: npm run probar   (compila con una URL falsa y levanta vite preview)
import { spawn, execSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const API = 'http://supa.test'
const PUERTO = 4179
const BASE = `http://localhost:${PUERTO}`
const env = { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_ANON_KEY: 'clave-de-prueba' }
execSync('npx vite build --logLevel error', { env, stdio: 'inherit' })
const servidor = spawn('npx', ['vite', 'preview', '--port', String(PUERTO), '--strictPort'], { env, stdio: 'ignore' })
mkdirSync('pruebas/capturas', { recursive: true })

const hoy = new Date().toISOString().slice(0, 10)
const YO = '11111111-1111-1111-1111-111111111111'
const OTRO = '22222222-2222-2222-2222-222222222222'
const OT = 'aaaaaaaa-0000-0000-0000-000000000001'
const T1 = 'bbbbbbbb-0000-0000-0000-000000000001'
const T2 = 'bbbbbbbb-0000-0000-0000-000000000002'
const tarea = (id, titulo, extra = {}) => ({
  id, ot_id: OT, codigo: 'C-1', titulo, descripcion: '', responsable_id: YO, responsable_texto: null, estado: 'Programada',
  motivo_bloqueo: null, avance: 0, depende_de: null, terceros: false, requiere_materiales: false,
  programado_inicio: hoy, programado_inicio_hora: '08:00:00', programado_fin: hoy, programado_fin_hora: '17:00:00',
  presupuesto_inicio: hoy, presupuesto_inicio_hora: '08:00:00', presupuesto_fin: hoy, presupuesto_fin_hora: '17:00:00',
  dias_planificados: [], inicio_real: null, fin_real: null, version: 3, tarea_ayudantes: [],
  ordenes_trabajo: { numero: '01-26-040', matricula: 'LV-RED' }, personas: { nombre: 'Ana Prueba' },
  item: 1, referencia: 'TASK 25-60-00-210', mh_rt: 4, mh_oficina: 5, taller_tercero_id: null,
  inspeccionado_por: null, inspeccionado_en: null, observacion_inspeccion: null, ...extra,
})
const T3 = 'bbbbbbbb-0000-0000-0000-000000000003'
const datos = {
  tareas: [tarea(T1, 'Inspección 100 h', { materiales: [{ estado: 'A pedir' }, { estado: 'Recibido' }] }), tarea(T2, 'Cambio de aceite', { item: 2, depende_de: T1, estado: 'Bloqueada', motivo_bloqueo: 'Falta filtro' }),
    tarea(T3, 'Overhaul Starter Generator', { item: 3, terceros: true, taller_tercero_id: 'tal1', estado: 'Terminada' }),
    tarea('bbbbbbbb-0000-0000-0000-000000000004', 'Inspection Document 1', { item: 1, ot_id: 'ot2', ordenes_trabajo: { numero: '01-26-029', matricula: 'LV-VIP' } })],
  talleres_terceros: [{ id: 'tal1', nombre: 'CG - Turbines', codigo_anac: '1B-469' }],
  componentes: [{ id: 'm1', matricula: 'LV-RED', clase: 'motor', posicion: 1, tipo: 'TURBORREACTOR', marca: 'WILLIAMS INTERNATIONAL', modelo: 'FJ44-3A-24', part_number: '75000-200', numero_serie: '216279', anio_fabricacion: 2011, cert_tipo: 'E3GL', tbo: 'NIL' }],
  manuales: [{ id: 'man1', matricula: 'LV-RED', nombre: 'AIRCRAFT MAINTENANCE MANUAL', part_number: '525AMM', revision: '22', fecha: hoy }],
  ot_componentes: [{ ot_id: OT, componente_id: 'm1', horas_totales: 4281.4, ciclos_totales: 3516, desde_overhaul: '---' }],
  materiales: [{ id: 'mat1', ot_id: OT, tarea_id: T1, clase: 'Consumible', part_number: null, descripcion: 'Sellador PR-1422', cantidad: 1, unidad: 'u', observacion: null, estado: 'A pedir', proveedor: null, fecha_estimada: null, solicitado_por: YO, solicitado_en: hoy, version: 1 }],
  stock_actual: [{ id: 'art1', clase: 'Consumible', part_number: 'PR-1422', descripcion: 'Sellador', unidad: 'cart', controla_stock: true, stock_minimo: 2, ubicacion: 'Estante A2', activo: true, version: 1, existencia: 5, bajo_minimo: false, proximo_vencimiento: '2027-03-01' },
    { id: 'art2', clase: 'Consumible', part_number: null, descripcion: 'Lockwire 0.032', unidad: 'rollo', controla_stock: true, stock_minimo: 2, ubicacion: null, activo: true, version: 1, existencia: 1, bajo_minimo: true, proximo_vencimiento: null }],
  stock_lotes: [{ articulo_id: 'art1', lote: 'L1', vencimiento: '2027-03-01', existencia: 3 }, { articulo_id: 'art1', lote: 'L2', vencimiento: '2027-09-01', existencia: 2 }],
  movimientos_stock: [{ id: 'mv1', articulo_id: 'art1', tipo: 'Entrada', cantidad: 5, lote: 'L1', vencimiento: '2027-03-01', origen: 'Aeroparts', certificado: 'R-0001', ot_id: null, tarea_id: null, material_id: null, observacion: null, registrado_por: YO, fecha: new Date().toISOString(), articulos: { descripcion: 'Sellador', unidad: 'cart' } }],
  horas_tarea: [{ tarea_id: T1, mh_real: 6.5 }],
  personas: [
    { id: YO, nombre: 'Ana Prueba', email: 'ana@ejemplo.com', activo: true, puede_oficina: true, puede_tv: true, puede_trabajo: true, es_admin: true, version: 1 },
    { id: OTRO, nombre: 'Beto Prueba', email: 'beto@ejemplo.com', activo: true, puede_oficina: false, puede_tv: false, puede_trabajo: true, es_admin: false, version: 1 },
  ],
  ordenes_trabajo: [{ id: OT, tipo: 'cliente', numero: '01-26-040', matricula: 'LV-RED', cliente_id: 'c1', fecha_apertura: hoy, descripcion: 'Anual', estado: 'Abierta', revisar: null, creado_en: hoy, tareas: [{ count: 2 }],
    fecha_entrada: hoy, fecha_salida_estimada: null, fecha_salida: null, horas_totales: 4337.3, ciclos_totales: 3571, intervalo_plan: null, mecanico_id: null, inspector_id: null, oficina_id: null }],
  clientes: [{ id: 'c1', codigo: 1, nombre: 'DIGITAL', razon_social: 'DIGITAL AIR TAXI S.A.', responsable: 'Responsable Prueba', cuit: null, telefono: null, email: null, direccion: null, cesa: 'ANAC-269' }, { id: 'c2', codigo: 2, nombre: 'DANGUS' }],
  aeronaves: [{ matricula: 'LV-RED', cliente_id: 'c1', modelo: '525A', marca: 'TEXTRON AVIATION INC.', numero_serie: '525A-0473', cert_tipo: 'A1WI', tipo: 'AVION' }, { matricula: 'LV-BGR', cliente_id: 'c2', modelo: null }],
  contador_ot: [{ ultimo: 40 }],
  estado_reloj: [{ persona_id: YO, presencia: 'dentro', lugar: 'H001', ultimo_mov: 'mmmm' }],
  relojes_abiertos: [],
  actividad_actual: [{ persona_id: YO, nombre: 'Ana Prueba', presencia: 'dentro', lugar: 'Hangar Ubrix', tareas_abiertas: [{ tarea_id: T1, titulo: 'Inspección 100 h', codigo: null, ot: '01-26-040', matricula: 'LV-RED', desde: new Date(Date.now() - 3600e3).toISOString() }] }],
  horas_diarias: [
    { persona_id: YO, nombre: 'Ana Prueba', dia: hoy, tipo: 'PRESENCIA', tarea_id: null, tarea_titulo: null, ot: null, matricula: null, horas: 8 },
    { persona_id: YO, nombre: 'Ana Prueba', dia: hoy, tipo: 'TAREA', tarea_id: T1, tarea_titulo: '=Inspección', ot: '01-26-040', matricula: 'LV-RED', horas: 5.5 },
  ],
  legajos: [{ persona_id: YO, dni: '1', cuil: '2', domicilio: null, telefono: null, cma_vence: hoy, licencias: ['A'], version: 1 }],
  legajo_documentos: [],
}
const rpc = {
  mi_perfil: { id: YO, nombre: 'Ana Prueba', email: 'ana@ejemplo.com', oficina: true, tv: true, trabajo: true, admin: true, rt: true, inspector: true, compras: true },
  qr_presencia: { codigo: 'H001.P.9999999999999.firma', vence_ms: 0, lugar: 'Hangar Ubrix' },
  tarea_para_fichar: { id: T2, titulo: 'Cambio de aceite', codigo: null, descripcion: '', estado: 'Programada', motivo_bloqueo: null, ot: '01-26-040', matricula: 'LV-RED', responsable_id: YO, depende_de_titulo: 'Inspección 100 h', depende_de_estado: 'En curso' },
  fichar: { guardado: true }, reprogramar_tarea: {}, terminar_tarea_oficina: {}, crear_ot: { numero: '01-26-041' }, inspeccionar_tarea: {},
}

let fallas = 0
const llamadas = []
function revisar(cond, msj) { if (cond) console.log('  ok  ' + msj); else { fallas++; console.log('  MAL ' + msj) } }

async function esperarServidor() {
  for (let i = 0; i < 50; i++) { try { await fetch(BASE); return } catch { await new Promise(r => setTimeout(r, 200)) } }
  throw new Error('vite preview no arrancó')
}

const navegador = await chromium.launch()
try {
  await esperarServidor()
  const ctx = await navegador.newContext({ viewport: { width: 1280, height: 860 } })
  await ctx.addInitScript(() => {
    const exp = Math.floor(Date.now() / 1000) + 3600
    localStorage.setItem('sb-supa-auth-token', JSON.stringify({
      access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp,
      user: { id: 'u', email: 'ana@ejemplo.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' },
    }))
  })
  await ctx.route(API + '/**', async ruta => {
    const req = ruta.request()
    const url = new URL(req.url())
    const [, , , tipo, nombre] = url.pathname.split('/')     // /rest/v1/<tabla> o /rest/v1/rpc/<fn>
    llamadas.push({ metodo: req.method(), ruta: url.pathname, cuerpo: req.postData() })
    if (url.pathname.startsWith('/auth/')) return ruta.fulfill({ json: {} })
    if (tipo === 'rpc') return ruta.fulfill({ json: rpc[nombre] ?? null })
    if (req.method() !== 'GET') return ruta.fulfill({ status: 201, json: [{ id: 'nuevo' }] })
    let filas = datos[tipo] ?? []
    // Filtros simples de PostgREST: col=eq.valor y col=in.(a,b)
    for (const [col, v] of url.searchParams) {
      if (['select', 'order', 'limit', 'offset', 'or'].includes(col)) continue
      if (v.startsWith('eq.')) filas = filas.filter(f => String(f[col]) === v.slice(3))
      else if (v.startsWith('in.(')) { const xs = v.slice(4, -1).split(',').map(x => x.replace(/"/g, '')); filas = filas.filter(f => xs.includes(String(f[col]))) }
    }
    if ((req.headers()['accept'] ?? '').includes('vnd.pgrst.object')) return ruta.fulfill({ json: filas[0] ?? null })
    return ruta.fulfill({ json: filas })
  })

  const pagina = await ctx.newPage()
  const errores = []
  pagina.on('pageerror', e => errores.push(e.message))
  pagina.on('console', m => { if (m.type() === 'error') errores.push(m.text()) })
  pagina.on('dialog', d => d.accept())

  async function visitar(ruta, texto, captura) {
    await pagina.goto(BASE + ruta)
    try { await pagina.getByText(texto).first().waitFor({ timeout: 8000 }) } catch (e) {
      console.log('  Pantalla:', (await pagina.locator('body').innerText()).slice(0, 300), '\n  Errores:', errores.join(' | '))
      throw e
    }
    await pagina.screenshot({ path: `pruebas/capturas/${captura}.png`, fullPage: true })
    revisar(true, `${ruta} muestra "${texto}"`)
  }

  console.log('Páginas')
  await visitar('/', 'Hola, Ana', 'portal')
  await visitar('/oficina', 'Inspección 100 h', 'oficina')
  await visitar('/ot', '01-26-040', 'ot')
  await visitar('/tiempos', 'Ana Prueba', 'tiempos')
  await visitar('/personal', 'beto@ejemplo.com', 'personal')
  await visitar('/tv', 'En el taller (1)', 'tv')
  revisar(await pagina.locator('.qr img').count() === 1, 'la TV dibuja el QR')
  revisar(await pagina.locator('.tv-gantt .gantt-grupo').count() >= 1 && await pagina.locator('.tv-gantt .gantt-barra').count() > 0, 'la TV muestra el Gantt por OT')
  revisar(await pagina.locator('.tv-gantt select').count() === 0, 'el Gantt de la TV no tiene controles')

  console.log('Mi trabajo')
  await visitar('/trabajo?scan=H001.P.1.f', 'Mis tareas', 'trabajo')
  llamadas.length = 0
  await pagina.getByRole('button', { name: 'Break' }).click()
  await pagina.getByText('Listo: break.').waitFor()
  const f1 = JSON.parse(llamadas.find(l => l.ruta.endsWith('/rpc/fichar')).cuerpo)
  revisar(f1.p_accion === 'BREAK' && f1.p_qr === 'H001.P.1.f' && f1.p_ultimo_mov === 'mmmm', 'Break manda el QR escaneado y el último movimiento')
  revisar(!pagina.url().includes('scan='), 'después de fichar se quita el QR de la dirección')

  await visitar('/trabajo?tarea=' + T2, 'Tarea escaneada', 'trabajo-qr')
  llamadas.length = 0
  await pagina.locator('.panel', { hasText: 'Tarea escaneada' }).getByRole('button', { name: 'Iniciar' }).click()
  await pagina.getByText('Tarea con dependencia').waitFor()
  await pagina.getByRole('button', { name: 'Iniciar igual' }).click()
  await pagina.getByText('Listo: iniciar.').waitFor()
  const f2 = JSON.parse(llamadas.find(l => l.ruta.endsWith('/rpc/fichar')).cuerpo)
  revisar(f2.p_accion === 'INICIAR' && f2.p_tarea === T2 && f2.p_dependencia_aceptada === true && f2.p_qr === null, 'Iniciar con dependencia aceptada')

  console.log('Oficina')
  await visitar('/oficina', 'Inspección 100 h', 'oficina')
  await pagina.getByText('Inspección 100 h').first().click()
  await pagina.getByRole('dialog').waitFor()
  await pagina.screenshot({ path: 'pruebas/capturas/editor.png' })
  llamadas.length = 0
  await pagina.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click()
  await pagina.getByRole('dialog').waitFor({ state: 'detached' })
  const patch = llamadas.find(l => l.metodo === 'PATCH' && l.ruta.endsWith('/tareas'))
  revisar(patch && JSON.parse(patch.cuerpo).version === 3, 'Guardar manda la versión leída')

  await pagina.getByText('Inspección 100 h').first().click()
  await pagina.getByRole('button', { name: 'Reprogramar' }).click()
  await pagina.getByRole('button', { name: 'Reprogramar' }).last().click()
  revisar(await pagina.getByText('Indicá el motivo de la reprogramación.').isVisible(), 'Reprogramar exige motivo')
  await pagina.keyboard.press('Escape')
  await pagina.keyboard.press('Escape')

  await pagina.getByRole('button', { name: 'Ver Gantt' }).click()
  await pagina.locator('.gantt-barra').first().waitFor()
  await pagina.screenshot({ path: 'pruebas/capturas/gantt.png', fullPage: true })
  revisar(true, 'el Gantt dibuja barras')

  console.log('OT')
  await visitar('/ot', '01-26-040', 'ot')
  await pagina.getByRole('button', { name: 'Nueva OT' }).click()
  await pagina.getByPlaceholder('LV-XXX').fill('lv-bgr')
  revisar(await pagina.getByText('02-' + hoy.slice(2, 4) + '-041').isVisible(), 'la vista previa usa el cliente de la matrícula (02) y el correlativo 041')
  await pagina.getByPlaceholder('LV-XXX').fill('LV-NEW')
  revisar(await pagina.getByText('Matrícula nueva').isVisible(), 'matrícula nueva pide cliente')
  await pagina.screenshot({ path: 'pruebas/capturas/nueva-ot.png' })

  console.log('OT completa')
  await visitar('/ot/' + OT, 'Tareas (WO-01B)', 'detalle-ot')
  revisar(await pagina.getByText('CG - Turbines').isVisible(), 'el trabajo de terceros muestra su taller')
  revisar(await pagina.locator('tfoot').first().innerText().then(t => t.includes('6,50')), 'suma las MH reales')
  await visitar('/ot/' + OT + '/imprimir', 'WORK PACKAGE LIST // SCHEDULED', 'paquete-ot')
  await pagina.waitForFunction(() => document.querySelectorAll('.hoja .qr img').length >= 2)
  revisar(await pagina.locator('.hoja').count() === 4, 'el paquete tiene WO-01A, WO-01B, WO-01C y materiales')
  revisar(await pagina.getByText('216279').first().isVisible(), 'la WO-01A muestra el motor con su S/N')
  await pagina.emulateMedia({ media: 'print' })
  await pagina.pdf({ path: 'pruebas/capturas/paquete-ot.pdf', format: 'A4', printBackground: true })
  await pagina.emulateMedia({ media: 'screen' })
  revisar(true, 'se genera el PDF')

  await visitar('/aeronaves', 'LV-RED', 'aeronaves')
  await pagina.getByText('LV-RED').first().click()
  await pagina.getByText('Motor # 1 (IZQ/CEN)').waitFor()
  revisar(await pagina.locator('input[value="216279"]').count() === 1, 'la ficha muestra el motor')
  await pagina.screenshot({ path: 'pruebas/capturas/ficha-aeronave.png' })
  await pagina.keyboard.press('Escape')

  await visitar('/compras', 'Sellador PR-1422', 'compras')
  llamadas.length = 0
  await pagina.getByLabel('Estado').first().selectOption('Pedido')
  await pagina.waitForTimeout(300)
  const pm = llamadas.find(l => l.metodo === 'PATCH' && l.ruta.endsWith('/materiales'))
  revisar(pm && JSON.parse(pm.cuerpo).estado === 'Pedido' && JSON.parse(pm.cuerpo).version === 1, 'Compras cambia el estado con la versión')

  await visitar('/inspeccion', 'Overhaul Starter Generator', 'inspeccion')
  llamadas.length = 0
  await pagina.getByRole('button', { name: 'Inspeccionar' }).first().click()
  await pagina.getByRole('button', { name: 'Firmar inspección' }).click()
  await pagina.getByText('Inspección registrada').waitFor()
  revisar(llamadas.some(l => l.ruta.endsWith('/rpc/inspeccionar_tarea')), 'el inspector firma')

  await visitar('/trabajo', 'Mis tareas', 'trabajo')
  llamadas.length = 0
  await pagina.getByRole('button', { name: 'Pedir material' }).first().click()
  await pagina.getByLabel('Qué necesitás').fill('Lockwire')
  await pagina.getByRole('button', { name: 'Pedir', exact: true }).click()
  await pagina.getByText('Pedido enviado a Compras.').waitFor()
  const pp = llamadas.find(l => l.metodo === 'POST' && l.ruta.endsWith('/materiales'))
  revisar(pp && JSON.parse(pp.cuerpo).descripcion === 'Lockwire', 'el mecánico pide material para su tarea')

  console.log('Stock')
  await visitar('/stock', 'Lockwire 0.032', 'stock')
  revisar(await pagina.getByText('Bajo mínimo: 1').isVisible(), 'avisa lo que está bajo mínimo')
  llamadas.length = 0
  await pagina.locator('tr', { hasText: 'PR-1422' }).getByRole('button', { name: '− Salida' }).click()
  await pagina.getByRole('dialog').getByText('L1 · hay 3').waitFor({ state: 'attached' })
  revisar(await pagina.getByRole('dialog').getByLabel('Lote').inputValue() === 'L1', 'la salida propone el lote que vence primero')
  await pagina.getByRole('dialog').getByLabel('Para la OT').selectOption({ label: '01-26-040 · LV-RED' })
  await pagina.getByRole('dialog').getByRole('button', { name: 'Registrar' }).click()
  await pagina.getByRole('dialog').waitFor({ state: 'detached' })
  const ms = JSON.parse(llamadas.find(l => l.metodo === 'POST' && l.ruta.endsWith('/movimientos_stock')).cuerpo)
  revisar(ms.tipo === 'Salida' && ms.articulo_id === 'art1' && ms.lote === 'L1' && ms.ot_id === OT, 'registra la salida con lote y OT')
  await pagina.getByRole('button', { name: 'Registrar movimiento' }).click()
  await pagina.getByRole('dialog').getByLabel('Movimiento').selectOption('Ajuste')
  await pagina.getByRole('dialog').getByRole('button', { name: 'Registrar' }).click()
  revisar(await pagina.getByText('Elegí el artículo.').isVisible(), 'el movimiento pide artículo')
  await pagina.keyboard.press('Escape')

  await visitar('/compras', 'Sellador PR-1422', 'compras')
  revisar(await pagina.getByText('Stock bajo mínimo: 1').isVisible(), 'Compras avisa el stock bajo mínimo')
  llamadas.length = 0
  await pagina.getByRole('button', { name: 'Sacar del stock' }).first().click()
  await pagina.getByRole('dialog').getByLabel('Artículo').selectOption('art1')
  await pagina.getByRole('dialog').getByText('L1 · hay 3').waitFor({ state: 'attached' })
  await pagina.getByRole('dialog').getByRole('button', { name: 'Registrar' }).click()
  await pagina.getByRole('dialog').waitFor({ state: 'detached' })
  const mm = JSON.parse(llamadas.find(l => l.metodo === 'POST' && l.ruta.endsWith('/movimientos_stock')).cuerpo)
  revisar(mm.material_id === 'mat1' && mm.tipo === 'Salida' && mm.cantidad === 1, 'sacar del stock para un material de la OT')
  llamadas.length = 0
  await pagina.getByPlaceholder('Escribí o elegí del stock').fill('Sellador · PR-1422')
  await pagina.getByRole('button', { name: 'Agregar' }).click()
  await pagina.waitForTimeout(300)
  const nm = JSON.parse(llamadas.find(l => l.metodo === 'POST' && l.ruta.endsWith('/materiales')).cuerpo)
  revisar(nm.articulo_id === 'art1' && nm.part_number === 'PR-1422' && nm.unidad === 'cart' && nm.origen === 'Stock', 'elegir del catálogo completa P/N, unidad y origen')

  console.log('Gantt arrastrable')
  await visitar('/oficina', 'Inspección 100 h', 'oficina')
  revisar(await pagina.locator('tr.corte-ot').count() === 2, 'la tabla separa las tareas por OT')
  revisar(await pagina.getByText('🔧 1 de 2 sin llegar').isVisible(), 'la tarea muestra sus materiales sin tilde')
  revisar(await pagina.locator('.progreso').count() >= 3, 'las tareas muestran la barra de avance')
  llamadas.length = 0
  await pagina.getByLabel('Marcar hecha: Inspección 100 h').click()
  await pagina.waitForTimeout(300)
  revisar(llamadas.some(l => l.ruta.endsWith('/rpc/terminar_tarea_oficina')) && !(await pagina.getByRole('dialog').count()), 'el tilde marca la tarea hecha sin abrir el editor')
  revisar((await pagina.locator('tr.corte-ot').first().innerText()).includes('01-26-029'), 'las OT van en orden de número (029 antes que 040)')
  await pagina.getByRole('button', { name: 'Ver Gantt' }).click()
  await pagina.locator('.gantt-grupo').first().waitFor()
  revisar(await pagina.locator('.gantt-grupo').count() === 2, 'el Gantt separa por OT')
  await pagina.screenshot({ path: 'pruebas/capturas/gantt-por-ot.png' })
  const barra = pagina.locator('.gantt-barra.movible').first()
  await barra.waitFor()
  const caja = await barra.boundingBox()
  await pagina.mouse.move(caja.x + 4, caja.y + caja.height / 2)
  await pagina.mouse.down()
  for (let i = 1; i <= 6; i++) await pagina.mouse.move(caja.x + 4 + i * (caja.width + 2) / 2, caja.y + caja.height / 2)
  await pagina.screenshot({ path: 'pruebas/capturas/gantt-arrastrando.png' })
  await pagina.mouse.up()
  await pagina.getByText('Reprogramar (TO)').waitFor()
  const nuevoInicio = await pagina.getByRole('dialog').locator('input[type=date]').first().inputValue()
  const esperado = new Date(Date.parse(hoy + 'T12:00:00Z') + 3 * 86400e3).toISOString().slice(0, 10)
  revisar(nuevoInicio === esperado, `arrastrar 3 días propone ${esperado} (vino ${nuevoInicio})`)
  await pagina.keyboard.press('Escape')

  const reales = errores.filter(e => !/favicon/.test(e))
  revisar(reales.length === 0, 'sin errores en la consola' + (reales.length ? ': ' + reales.join(' | ') : ''))
} finally {
  await navegador.close()
  servidor.kill()
}
console.log(fallas ? `\n${fallas} prueba(s) fallaron` : '\nTodo bien')
process.exit(fallas ? 1 : 0)
