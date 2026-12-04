export interface OrderItem { id: string; sku: string | null; name: string; qty: number; price: number; unit: string }

export interface PlaceOrderArgs {
  items: OrderItem[]
  total: number
  client: { id: string | null; name: string | null; phone: string | null; email?: string | null; companyId?: string | null }
  locationId: string | null
  address: string | null
}

export interface StockShortage { name: string; requested: number; available: number }

export type PlaceOrderResult =
  | { ok: true; orderNumber: string | null; invoiceUrl: string | null }
  | { ok: false; shortage: StockShortage[] }
