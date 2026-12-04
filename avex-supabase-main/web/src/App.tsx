import { NavLink, Navigate, Route, Routes, Link } from 'react-router-dom'
import type { ReactElement } from 'react'
import { configurado, errorLogin } from './lib/supabase'
import { useSesion, entrarConGoogle, salir } from './lib/sesion'
import { SECCIONES, puede as puedeP, type Permiso } from './lib/secciones'
import Portal from './paginas/Portal'
import MiTrabajo from './paginas/MiTrabajo'
import Tv from './paginas/Tv'
import Oficina from './paginas/Oficina'
import Ots from './paginas/Ots'
import Personal from './paginas/Personal'
import Tiempos from './paginas/Tiempos'
import DetalleOt from './paginas/DetalleOt'
import ImprimirOt from './paginas/ImprimirOt'
import Aeronaves from './paginas/Aeronaves'
import Compras from './paginas/Compras'
import Stock from './paginas/Stock'
import Inspeccion from './paginas/Inspeccion'

function Login({ mensaje }: { mensaje?: string }) {
  return (
    <div className="centro">
      <img src="/logo-avex.png" alt="AVEX Air Service" width={140} />
      {mensaje && <p className="muted">{mensaje}</p>}
      {errorLogin && <p className="aviso error">Google no pudo iniciar la sesión: {errorLogin}</p>}
      <button className="primario grande" onClick={() => entrarConGoogle()}>Entrar con Google</button>
    </div>
  )
}

export default function App() {
  const s = useSesion()
  if (!configurado) return <div className="centro"><h1>Falta configurar</h1><p className="muted">Completá VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en web/.env.</p></div>
  if (s.tipo === 'cargando') return <div className="centro"><p className="muted">Cargando…</p></div>
  if (s.tipo === 'sin-sesion') return <Login />
  if (s.tipo === 'error') return <div className="centro"><p className="aviso error">{s.mensaje}</p><button onClick={() => location.reload()}>Reintentar</button></div>
  if (s.tipo === 'no-habilitada') return (
    <div className="centro">
      <h1>Cuenta no habilitada</h1>
      <p className="muted">{s.email} no está registrada o está inactiva. Pedile a un administrador que te dé acceso.</p>
      <button onClick={() => salir()}>Usar otra cuenta</button>
    </div>
  )

  const perfil = s.perfil
  const puede = (p: Permiso) => puedeP(perfil, p)
  const proteger = (p: Permiso, el: ReactElement) => puede(p) ? el : <Navigate to="/" replace />
  const visibles = SECCIONES.filter(x => puede(x.permiso) && x.ruta !== '/tv')

  return (
    <Routes>
      <Route path="/tv" element={proteger('tv', <Tv />)} />
      <Route path="/ot/:id/imprimir" element={proteger('planificar', <ImprimirOt />)} />
      <Route path="*" element={
        <>
          <header className="barra">
            <Link to="/" className="marca"><img src="/logo-avex.png" alt="AVEX" height={30} /></Link>
            <nav>{visibles.map(x => <NavLink key={x.ruta} to={x.ruta}>{x.nombre}</NavLink>)}</nav>
            <span className="muted chico">{perfil.nombre}</span>
            <button onClick={() => salir()}>Salir</button>
          </header>
          <main className="contenido">
            <Routes>
              <Route path="/" element={<Portal />} />
              <Route path="/trabajo" element={proteger('trabajo', <MiTrabajo />)} />
              <Route path="/oficina" element={proteger('planificar', <Oficina />)} />
              <Route path="/ot" element={proteger('planificar', <Ots />)} />
              <Route path="/ot/:id" element={proteger('planificar', <DetalleOt />)} />
              <Route path="/aeronaves" element={proteger('planificar', <Aeronaves />)} />
              <Route path="/inspeccion" element={proteger('inspector', <Inspeccion />)} />
              <Route path="/compras" element={proteger('compras', <Compras />)} />
              <Route path="/stock" element={proteger('compras', <Stock />)} />
              <Route path="/tiempos" element={proteger('oficina', <Tiempos />)} />
              <Route path="/personal" element={proteger('admin', <Personal />)} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </>
      } />
    </Routes>
  )
}
