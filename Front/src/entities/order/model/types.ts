export type OrderStatus = 'new'|'queued'|'sent'|'needs_attention'|'cancelled'

export interface OrderLine {
  productId: string|null
  sourceRef?: string|null
  sku: string|null
  name: string
  unit: string
  qty: number
  unitPrice: number|null
  lineTotal: number|null
}

export interface Order {
  id: string
  number: string
  createdAt: string
  total: number|null
  status: OrderStatus|null
  invoiceUrl: string
  lines: OrderLine[]
}

export const ORDER_STATUS:Record<OrderStatus,{label:string}> = {
  new:{label:'Новый'},
  queued:{label:'Передаётся в CRM'},
  sent:{label:'Передан в CRM'},
  needs_attention:{label:'Требует внимания'},
  cancelled:{label:'Отменён'},
}
