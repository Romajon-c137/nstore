import type { Metadata, Viewport } from 'next'
import { SITE } from '@/shared/lib/seo'
import localFont from 'next/font/local'
import Providers from '@/app/providers/Providers'
import '@/app/styles/globals.css'
import '@/features/shopping/ui/shop.css'

const onest = localFont({ src: '../src/app/fonts/Onest.ttf', variable: '--font-onest', display: 'swap' })
const unbounded = localFont({ src: '../src/app/fonts/Unbounded.ttf', variable: '--font-display', display: 'swap' })

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: 'nStore — поставки для HoReCa и офисов',
  description: 'Кофе, молоко, сиропы, соусы и напитки. Оптовые поставки по Астане и Казахстану.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icons/icon.svg', apple: '/icons/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'nStore', statusBarStyle: 'default' },
}
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#12306E' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="ru" className={`${onest.variable} ${unbounded.variable}`}><body><Providers>{children}</Providers></body></html>
}
