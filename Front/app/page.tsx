import { Suspense } from 'react'
import type { Metadata } from 'next'
import { Page } from '@/views/shop'

export const metadata: Metadata = {
  title: 'Каталог — nStore · оптовые поставки для HoReCa и офисов',
  description: 'Оптовые поставки для HoReCa, магазинов и офисов. Каталог продуктов, прямые цены и доставка по Астане и Казахстану.',
  alternates: { canonical: '/' },
  openGraph: { title: 'Nstore — оптовые поставки продуктов питания', description: 'Каталог продуктов для бизнеса с доставкой по Казахстану.', images: ['/og-cover.png'] },
}

export default function RoutePage() {
  return <Suspense fallback={<p role="status">Загрузка…</p>}><Page /></Suspense>
}
