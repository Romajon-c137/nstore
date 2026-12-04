'use client'
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
export default function RegisterPage() {
  const router = useRouter()
  useEffect(() => { const invite = new URLSearchParams(window.location.search).get('invite'); router.replace('/login?register=1' + (invite ? `&invite=${encodeURIComponent(invite)}` : '')) },[router])
  return <p>Загрузка регистрации…</p>
}
