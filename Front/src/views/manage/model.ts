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
  hit_slot: number | null; promotion_slot: number | null; promotion_price: string | null; has_photo: boolean; manual_fields: string[]; fetched_at: string | null; updated_at: string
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
export interface Customer {
  id:string; email:string; first_name:string; last_name:string; full_name:string; phone:string
  is_active:boolean; date_joined:string; last_login:string|null; addresses_count:number; orders_count:number; orders_total:string|null
}
export interface CustomerDetail extends Customer {
  external_ref:string
  companies:{id:string;name:string;bin:string;is_active:boolean;role:'owner'|'buyer'|'viewer';can_order:boolean}[]
  addresses:{id:string;company:string|null;company_name:string|null;label:string;city:string;line:string;comment:string;is_default:boolean;created_at:string;updated_at:string}[]
  orders:{id:string;number:string;company:string|null;company_name:string|null;status:string;pricing_state:string;currency:string;subtotal:string|null;total:string|null;contact_name:string;contact_phone:string;contact_email:string;delivery_method:string;delivery_address:string;comment:string;crm_external_id:string;crm_sent_at:string|null;invoice_url:string|null;created_at:string;updated_at:string;lines:{id:string;variant:string|null;source_ref:string;sku:string;title:string;unit:string;quantity:string;unit_price:string|null;line_total:string|null;currency:string;price_list_code:string;available_quantity:string|null;availability:string;availability_checked_at:string|null;snapshot:Record<string,unknown>;created_at:string}[]}[]
}
export const parts: Record<string,string> = { catalog:'Каталог', prices:'Цены', stock:'Остатки', images:'Фотографии', reference_data:'Справочники', categories:'Категории' }
export const money = (value:string|null) => value == null ? 'Нет цены' : `${new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(Number(value))} ₸`
export const date = (value:string|null) => value ? new Date(value).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}) : 'Ещё не обновлялись'
