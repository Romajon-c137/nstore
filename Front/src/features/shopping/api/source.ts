import type { CatalogProduct,PricingContext } from '@/entities/catalog'
import type { Order } from '@/entities/order'
import type { PlaceOrderArgs,PlaceOrderResult } from '@/entities/order'
import { djangoSource } from './djangoSource'

export interface Customer {
  id: string
  name: string | null
  company: string | null
  phone: string | null
  email?: string | null
  companyId: string | null
  isClient: boolean
}

export interface CatalogSource {
  /** Временное правило источника; null означает отсутствие утверждённого минимума. */
  minimumOrderTotal: number | null
  /** Активные товары с ценой, разрешённой текущему покупателю/компании. */
  products(customer: Customer | null): Promise<CatalogProduct[]>
  /** Текущий пользователь (null — гость). */
  customer(): Promise<Customer | null>
  pricing(customer: Customer): Promise<PricingContext>
  orders(customer: Customer): Promise<Order[]>
  /** Точки доставки клиента. */
  locations(customer: Customer): Promise<DeliveryPoint[]>
  placeOrder(args: PlaceOrderArgs): Promise<PlaceOrderResult>
}

export interface DeliveryPoint { id: string; name: string; address: string | null }


export function getSource(): Promise<CatalogSource> {
  return process.env.NEXT_PUBLIC_CATALOG_SOURCE === 'demo'
    ? import('./demoSource').then(m => m.demoSource)
    : Promise.resolve(djangoSource)
}
