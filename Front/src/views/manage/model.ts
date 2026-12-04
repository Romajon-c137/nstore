export interface Variant {
  id: string; sku: string; source_name: string; display_name: string; unit: string
  package_label: string; package_qty: string; min_qty: string; qty_step: string
  is_active: boolean; manual_fields: string[]; retail_price_override: string | null
  price: string | null; source_price: string | null; stock: string | null
  image_url: string; images: { url: string | null; is_primary: boolean }[]
}
export interface Product {
  id: string; title: string; brand: string; description: string; seo_title: string; seo_description: string
  category: string | null; category_name: string; status: 'published'|'draft'|'archived'
  hit_slot: number | null; has_photo: boolean; manual_fields: string[]; fetched_at: string | null; updated_at: string
  variants: Variant[]
}
export interface Run {
  id: string; kind: string; status: 'queued'|'running'|'succeeded'|'failed'
  requested_parts: string[]; created_at: string; started_at: string; finished_at: string | null
  counters: Record<string, Record<string, number | string>>; error: string
}
export interface Overview {
  counts: { total: number; published: number; hidden: number; hits: number }
  categories: { id: string; name: string }[]
  automatic_sync_enabled: boolean; schedule_enabled: boolean; onec_configured: boolean
  stock_interval_seconds: number; catalog_interval_seconds: number
  last_stock_at: string | null; active_sync_id: string | null; runs: Run[]
}
export const parts: Record<string,string> = { catalog:'Каталог', prices:'Цены', stock:'Остатки', images:'Фотографии', reference_data:'Справочники', categories:'Категории' }
export const money = (value:string|null) => value == null ? 'Нет цены' : `${new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(Number(value))} ₸`
export const date = (value:string|null) => value ? new Date(value).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}) : 'Ещё не обновлялись'
