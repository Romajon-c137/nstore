import type { Metadata } from 'next'
import { Page } from '@/views/manage'

export const metadata: Metadata = {
  title: 'Управление магазином — nStore',
  robots: { index: false, follow: false },
}

export default function ManageRoute() { return <Page /> }
