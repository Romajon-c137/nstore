'use client'
import { useCurrentUser } from '@/entities/session'
import type { UserRole } from '@/shared/types'
import { redirect } from 'next/navigation'
export default function AuthGuard({children}: {children: React.ReactNode; roles?: UserRole[]}) {
  const {user,loading,error} = useCurrentUser()
  if (loading) return <p role="status">Загрузка…</p>
  if (error) return <p role="alert">Не удалось проверить вход. Обновите страницу.</p>
  if (!user) return redirect('/login')
  return <>{children}</>
}
