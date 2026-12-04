'use client'

import { InstallPrompt,PwaStatus,registerPWA } from '@/features/pwa'
import { LanguageProvider } from '@/shared/i18n/LanguageContext'
import ErrorBoundary from '@/shared/ui/ErrorBoundary'
import { QueryClient,QueryClientProvider,useQueryClient } from '@tanstack/react-query'
import { Suspense,useEffect,useState } from 'react'

function Lifecycle() {
  const client = useQueryClient()
  useEffect(() => {
    const refresh = () => { client.clear() }
    window.addEventListener('nstore-session', refresh)
    return () => window.removeEventListener('nstore-session', refresh)
  }, [client])
  useEffect(() => { registerPWA() }, [])
  return <><InstallPrompt /><PwaStatus /></>
}

export default function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } }))
  return <ErrorBoundary><QueryClientProvider client={client}><LanguageProvider>{children}<Suspense><Lifecycle /></Suspense></LanguageProvider></QueryClientProvider></ErrorBoundary>
}
