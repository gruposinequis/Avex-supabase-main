import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const clave = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

// Si el login con Google falla, Supabase vuelve con ?error_description=… (o en el #).
// Se lee antes de crear el cliente, que limpia la dirección.
function errorDeLogin(): string {
  const q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.slice(1))
  return q.get('error_description') ?? h.get('error_description') ?? q.get('error') ?? h.get('error') ?? ''
}
export const errorLogin = errorDeLogin()
if (errorLogin) history.replaceState(null, '', location.pathname)

export const configurado = Boolean(url && clave)

// La clave "anon" es pública por diseño: lo que cada usuario puede ver o
// cambiar lo decide la base (RLS), no la web.
export const supabase = createClient(url ?? 'http://sin-configurar.invalid', clave ?? 'sin-configurar', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
})
