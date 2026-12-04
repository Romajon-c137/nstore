'use client'

import { fmtMoney,IconRepeat,Sheet,type CatalogProduct } from '@/entities/catalog'
import { ORDER_STATUS,type Order } from '@/entities/order'
import { reorderItems } from '@/features/shopping/model/history'
import type { Cart } from '@/features/shopping/model/hooks'
import { Link } from '@/shared/lib/navigation'
import { useState } from 'react'

const DATE = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
export function MyPurchases({ isClient, orders, byId, cart, onToast, onRepeat, onRepeatCatalog }: {
  isClient: boolean
  orders: Order[]
  byId: Map<string,CatalogProduct>
  cart: Cart
  onToast: (text:string) => void
  onRepeat?: () => void
  onRepeatCatalog?: (rows:{rowId:string;quantity:number}[]) => void
}) {
  const [opened,setOpened] = useState<Order|null>(null)

  function repeat(order:Order) {
    const catalogRows = order.lines.flatMap(line => {
      const prefix = 'cabinet-catalog:'
      return line.sourceRef?.startsWith(prefix)
        ? [{rowId:line.sourceRef.slice(prefix.length),quantity:line.qty}]
        : []
    })
    if (catalogRows.length) {
      setOpened(null)
      onRepeatCatalog?.(catalogRows)
      return
    }
    const {items,missing} = reorderItems(order,byId)
    cart.clear()
    const count = cart.addMany(items)
    onToast(missing ? `Добавлено позиций: ${count} · ${missing} нет в каталоге` : 'Заказ добавлен в корзину')
    if (count) { setOpened(null);onRepeat?.() }
  }

  if (!isClient) return <div className="sh-empty"><div className="sh-empty-ico"><IconRepeat size={28}/></div><div className="big">История доступна после входа</div><Link href="/login" className="sh-btn navy" style={{textDecoration:'none'}}>Войти</Link></div>
  if (!orders.length) return <div className="sh-empty"><div className="big">Заказов пока нет</div><div>Здесь появятся отправленные накладные</div></div>

  return <>
    <div className="sh-order-list">
      {orders.map(order => <article key={order.id} className="sh-order-list-item">
        <div className="sh-order-list-main">
          <strong>Заказ № {order.number}</strong>
          <span>{DATE.format(new Date(order.createdAt)).replace(' г.','')} · {order.lines.length} поз.</span>
        </div>
        <span className={`sh-order-status ${order.status ?? ''}`}>{order.status ? ORDER_STATUS[order.status].label : 'Заказ создан'}</span>
        <strong className="sh-order-list-total">{order.total != null ? fmtMoney(order.total) : 'По запросу'}</strong>
        <button type="button" className="sh-btn soft" onClick={()=>setOpened(order)}>Открыть</button>
      </article>)}
    </div>

    {opened && <Sheet
      variant="center"
      title={`Заказ № ${opened.number}`}
      subtitle={DATE.format(new Date(opened.createdAt)).replace(' г.','')}
      onClose={()=>setOpened(null)}
      footer={<button type="button" className="sh-btn primary lg" onClick={()=>repeat(opened)}>Повторить заказ</button>}
    >
      <div className="sh-order-detail">
        <div className="sh-order-detail-lines">{opened.lines.map((line,index)=><div className="sh-order-detail-line" key={`${line.sourceRef??line.productId??line.sku??line.name}-${index}`}>
          <div><strong>{line.name}</strong><span>{line.qty} {line.unit} × {line.unitPrice!=null ? fmtMoney(line.unitPrice) : 'цена по запросу'}</span></div>
          <b>{line.lineTotal!=null ? fmtMoney(line.lineTotal) : '—'}</b>
        </div>)}</div>
        <div className="sh-order-detail-total"><span>Итого</span><strong>{opened.total!=null ? fmtMoney(opened.total) : 'По запросу'}</strong></div>
        {opened.invoiceUrl&&<a className="sh-btn soft sh-order-invoice-link" href={opened.invoiceUrl} target="_blank" rel="noreferrer">Открыть накладную PDF</a>}
      </div>
    </Sheet>}
  </>
}
