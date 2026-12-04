export type CatalogImage = { src: string; width: number | null; height: number | null; alt: string }
export type CatalogCell = { tag: 'th' | 'td'; className: string; text: string }
export type CabinetCatalogBrand = {
  id: string
  category: string
  name: string
  logo: CatalogImage | null
  photo: CatalogImage | null
  columns: string[]
  headers: CatalogCell[]
  rows: CatalogCell[][]
}
export type CabinetCatalogData = {
  title: string
  date: string
  wordmark: CatalogImage
  brands: CabinetCatalogBrand[]
  items: { id:string;legacyId:string;title:string;unitPrice:number }[]
}

export type CabinetCatalogSelection = { rowId: string; title: string; quantity: number; unitPrice: number }
