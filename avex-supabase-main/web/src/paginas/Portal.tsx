import { Link, Navigate } from 'react-router-dom'
import { usePerfil } from '../lib/sesion'
import { SECCIONES, puede } from '../lib/secciones'

export default function Portal() {
  const perfil = usePerfil()
  const mias = SECCIONES.filter(s => puede(perfil, s.permiso))
  // Un operario sin otros permisos va directo a fichar.
  if (mias.length === 1) return <Navigate to={mias[0].ruta} replace />
  return (
    <>
      <h1>Hola, {perfil.nombre.split(' ')[0]}</h1>
      {mias.length === 0 && <p className="muted">Tu cuenta no tiene secciones habilitadas todavía.</p>}
      <div className="grilla">
        {mias.map(s => (
          <Link key={s.ruta} to={s.ruta} className="panel" style={{ textDecoration: 'none', color: 'inherit' }}>
            <h2>{s.nombre}</h2>
            <p className="muted">{s.descripcion}</p>
          </Link>
        ))}
      </div>
    </>
  )
}
