import { djangoApi,DjangoApiError } from '@/shared/lib/djangoApi'
import { useEffect,useState } from 'react'

export interface SiteUser { id: string; email: string; first_name: string; last_name: string; phone: string; is_superuser?: boolean; companies: { id: string; name: string; bin: string; role: string; can_order: boolean }[] }
export async function currentUser(): Promise<SiteUser | null> {
  try { return await djangoApi<SiteUser>('/api/v1/auth/me/') }
  catch (error) { if (error instanceof DjangoApiError && [401,403].includes(error.status)) return null; throw error }
}
export function useCurrentUser() {
  const [user,setUser] = useState<SiteUser | null>(null)
  const [loading,setLoading] = useState(true)
  const [error,setError] = useState<Error | null>(null)
  useEffect(() => {
    let active = true
    const load = () => { currentUser().then(value => { if (active) { setUser(value); setError(null) } }).catch(e => { if (active) setError(e) }).finally(() => { if (active) setLoading(false) }) }
    load(); window.addEventListener('nstore-session',load)
    return () => { active = false; window.removeEventListener('nstore-session',load) }
  },[])
  return { user,loading,error }
}
