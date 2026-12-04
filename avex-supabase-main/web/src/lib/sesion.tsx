import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { Perfil } from './tipos'
import { mensajeError } from './util'

type EstadoSesion =
  | { tipo: 'cargando' }
  | { tipo: 'sin-sesion' }
  | { tipo: 'no-habilitada'; email: string }
  | { tipo: 'error'; mensaje: string }
  | { tipo: 'lista'; sesion: Session; perfil: Perfil }

const Contexto = createContext<EstadoSesion>({ tipo: 'cargando' })

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<EstadoSesion>({ tipo: 'cargando' })

  useEffect(() => {
    let vigente = true
    async function cargar(sesion: Session | null) {
      if (!sesion) { if (vigente) setEstado({ tipo: 'sin-sesion' }); return }
      const { data, error } = await supabase.rpc('mi_perfil')
      if (!vigente) return
      if (error) setEstado({ tipo: 'error', mensaje: mensajeError(error) })
      else if (!data || typeof data !== 'object' || !('nombre' in data)) setEstado({ tipo: 'no-habilitada', email: sesion.user.email ?? '' })
      else setEstado({ tipo: 'lista', sesion, perfil: data as Perfil })
    }
    supabase.auth.getSession().then(({ data }) => cargar(data.session))
    const { data } = supabase.auth.onAuthStateChange((evento, sesion) => {
      // Fuera del callback: llamar a Supabase dentro de él puede trabarse.
      if (evento === 'SIGNED_IN' || evento === 'SIGNED_OUT' || evento === 'USER_UPDATED') setTimeout(() => cargar(sesion), 0)
    })
    return () => { vigente = false; data.subscription.unsubscribe() }
  }, [])

  return <Contexto.Provider value={estado}>{children}</Contexto.Provider>
}

export function useSesion() {
  return useContext(Contexto)
}

/** Perfil del usuario; sólo dentro de páginas que ya verificaron la sesión. */
export function usePerfil(): Perfil {
  const s = useContext(Contexto)
  if (s.tipo !== 'lista') throw new Error('Sin sesión')
  return s.perfil
}

export function entrarConGoogle() {
  // Vuelve a la misma dirección (con ?scan= o ?tarea=) después de elegir la cuenta.
  return supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.href, queryParams: { prompt: 'select_account' } },
  })
}

export function salir() {
  return supabase.auth.signOut()
}
