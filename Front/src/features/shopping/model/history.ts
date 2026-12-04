import type { CatalogProduct } from '@/entities/catalog'
import type { Order,OrderLine } from '@/entities/order'

export interface Usual { product:CatalogProduct;qty:number;times:number;lastAt:string }

function skuIndex(byId:Map<string,CatalogProduct>) {
  const result=new Map<string,CatalogProduct>()
  for(const product of byId.values())if(product.sku)result.set(product.sku,product)
  return result
}

function resolveLine(line:OrderLine,byId:Map<string,CatalogProduct>,bySku:Map<string,CatalogProduct>) {
  return (line.productId&&byId.get(line.productId))||(line.sku&&bySku.get(line.sku))||null
}

export function purchaseStats(orders:Order[],byId:Map<string,CatalogProduct>):Usual[] {
  const bySku=skuIndex(byId)
  const stats=new Map<string,Usual>()
  for(const order of orders)for(const line of order.lines){
    const product=resolveLine(line,byId,bySku)
    if(!product)continue
    const current=stats.get(product.id)
    if(current)current.times+=1
    else stats.set(product.id,{product,qty:line.qty,times:1,lastAt:order.createdAt})
  }
  return [...stats.values()]
}

export const frequent=(stats:Usual[])=>stats.filter(item=>item.times>=2).sort((a,b)=>b.times-a.times||b.lastAt.localeCompare(a.lastAt))

export function reorderItems(order:Order,byId:Map<string,CatalogProduct>) {
  const bySku=skuIndex(byId)
  const items:{product:CatalogProduct;qty:number}[]=[]
  let missing=0
  for(const line of order.lines){const product=resolveLine(line,byId,bySku);if(product)items.push({product,qty:line.qty});else missing+=1}
  return {items,missing}
}
