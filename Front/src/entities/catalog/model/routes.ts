import { productSlug } from '@/shared/lib/seo'
import type { CatalogProduct } from './types'
export const productHref = (product: CatalogProduct) => `/product/${encodeURIComponent(product.storefrontSlug || productSlug(product))}`
export function findProduct(products: CatalogProduct[], slug: string) {
  return products.find(product => product.storefrontSlug === slug || productSlug(product) === slug || product.id === slug)
}
