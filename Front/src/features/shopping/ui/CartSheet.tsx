'use client'

import { fmtMoney,IconTrash,pluralGoods,ProductImage,Sheet,Stepper } from '@/entities/catalog'
import { orderKeys,type StockShortage } from '@/entities/order'
import { getSource,type Customer } from '@/features/shopping/api/source'
import type { Cart } from '@/features/shopping/model/hooks'
import { Link } from '@/shared/lib/navigation'
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query'
import { useEffect,useState } from 'react'
import { djangoJson } from '@/shared/lib/djangoApi'

const WA_NUMBER = '77005220006'

export function CartSheet({ cart, customer, onClose, onBrowse, mode = 'cart' }: {
  cart: Cart; customer: Customer | null; onClose: () => void; onBrowse: () => void; mode?: 'cart' | 'invoice'
}) {
  const qc = useQueryClient()
  const isClient = !!customer?.isClient
  const [addingAddress,setAddingAddress] = useState(false)
  const [addressError,setAddressError] = useState('')
  const [savingAddress,setSavingAddress] = useState(false)
  const [locId, setLocId] = useState<string | null>(null)
  const [contactPhone, setContactPhone] = useState(customer?.phone ?? '')
  const [shortage, setShortage] = useState<StockShortage[] | null>(null)
  const [done, setDone] = useState<{ number: string | null; invoiceUrl: string | null } | null>(null)

  const locationsQuery = useQuery({
    queryKey: ['shop-locations', customer?.id],
    queryFn: async () => (await getSource()).locations(customer!),
    enabled: isClient, staleTime: 60_000,
  })
  const locations = locationsQuery.data ?? []
  const { data: minimumOrderTotal = null } = useQuery({
    queryKey: ['shop-minimum-order-total'],
    queryFn: async () => (await getSource()).minimumOrderTotal,
    staleTime: Infinity,
  })
  useEffect(() => { if (locations.length === 1 && !locId) setLocId(locations[0].id) }, [locations, locId])
  useEffect(() => { setContactPhone(customer?.phone ?? '') }, [customer?.phone])

  const belowMin = isClient && minimumOrderTotal != null && minimumOrderTotal > 0 && cart.total < minimumOrderTotal
  const needLoc = isClient && !locations.some(location => location.id === locId && location.address)
  const needPhone = isClient && !contactPhone.trim()

  const order = useMutation({
    mutationFn: async () => {
      setShortage(null)
      const loc = locations.find(l => l.id === locId)
      if (!loc?.address) throw new Error("Выберите адрес доставки")
      return (await getSource()).placeOrder({
        items: cart.lines.map(l => ({ id: l.product.id, sku: l.product.sku || null, name: l.product.name, qty: l.qty, price: l.unitPrice, unit: l.product.unit })),
        total: cart.total,
        client: { id: customer!.id, name: customer!.name ?? customer!.company, phone: contactPhone.trim(), email: customer!.email, companyId: customer!.companyId },
        locationId: loc?.id ?? null,
        address: loc?.address ?? null,
      })
    },
    onSuccess: res => {
      if (!res.ok) { setShortage(res.shortage); return }
      setDone({ number: res.orderNumber, invoiceUrl: res.invoiceUrl })
      cart.clear()
      qc.invalidateQueries({ queryKey: orderKeys.lists() })
    },
  })

  if (done) {
    return (
      <Sheet title="Заказ принят" onClose={onClose}>
        <div className="sh-sheet-body">
          <div className="sh-empty">
            <div style={{ width: 64, height: 64, borderRadius: 20, background: 'var(--sh-primary-l)', color: 'var(--sh-primary)', display: 'grid', placeItems: 'center', margin: '0 auto' }}>
              <svg width={30} height={30} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 10 17l9-10" /></svg>
            </div>
            <div className="big">{done.number ? `Заказ № ${done.number}` : 'Заказ отправлен'}</div>
            <div>Менеджер подтвердит заказ и время доставки.</div>
            {done.invoiceUrl && (
              <>
                <iframe src={done.invoiceUrl} title="Накладная" style={{ width: '100%', height: 420, border: '1px solid var(--sh-line)', borderRadius: 12 }} />
                <a className="sh-btn soft" href={done.invoiceUrl} target="_blank" rel="noopener noreferrer">Открыть накладную PDF</a>
              </>
            )}
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <Link href="/cabinet?tab=orders" className="sh-btn ghost" style={{ textDecoration: 'none', width: 'auto', padding: '0 20px', marginTop: 16 }}>Мои заказы</Link>
              <button className="sh-btn primary" onClick={onClose}>Продолжить</button>
            </div>
          </div>
        </div>
      </Sheet>
    )
  }

  const waText = encodeURIComponent(
    `Здравствуйте! Хочу заказать:\n\n${cart.lines.map((l, i) => `${i + 1}. ${l.product.name}${l.product.sku ? ` (арт. ${l.product.sku})` : ''} — ${l.qty} ${l.product.unit} × ${fmtMoney(l.unitPrice)}`).join('\n')}\n\nИтого: ${fmtMoney(cart.total)}`,
  )

  const footer = cart.count > 0 && (
    <>
      {isClient && (
        <div className="sh-locs" role="radiogroup" aria-label="Куда доставить">
          {locations.map(l => (
            <button key={l.id} role="radio" aria-checked={locId === l.id} className={`sh-loc${locId === l.id ? ' on' : ''}`} onClick={() => setLocId(l.id)}>
              <b>{l.name}</b>{l.address && <span>{l.address}</span>}
            </button>
          ))}
        </div>
      )}
      {isClient && <>
        {locationsQuery.isLoading && <p role="status">Загружаем адреса…</p>}
        {locationsQuery.isError && <div className="sh-note err">Не удалось загрузить адреса. <button onClick={()=>locationsQuery.refetch()}>Повторить</button></div>}
        {!locationsQuery.isLoading && !locations.length && <p>Добавьте адрес для доставки заказа.</p>}
        {!addingAddress ? <button className="sh-btn soft" onClick={()=>setAddingAddress(true)}>+ Добавить адрес доставки</button> : <form className="sh-checkout-address" aria-label="Новый адрес доставки" onSubmit={async event=>{
          event.preventDefault();setAddressError('');setSavingAddress(true)
          const fields = Object.fromEntries(new FormData(event.currentTarget))
          try {
            const address = await djangoJson<{id:string;label:string;city:string;line:string}>('/api/v1/auth/addresses/','POST',fields)
            await qc.cancelQueries({queryKey:['shop-locations',customer?.id]})
            qc.setQueryData<{id:string;name:string;address:string}[]>(['shop-locations',customer?.id],old=>[...(old??[]),{id:address.id,name:address.label,address:[address.city,address.line].filter(Boolean).join(', ')}])
            setLocId(address.id);setAddingAddress(false)
            void qc.invalidateQueries({queryKey:['cabinet-addresses']})
          } catch(error){setAddressError((error as Error).message)}finally{setSavingAddress(false)}
        }}>
          <strong>Новый адрес доставки</strong>
          <label className="sh-order-field">Название<input name="label" required maxLength={100} placeholder="Дом, офис или кофейня"/></label>
          <label className="sh-order-field">Город<input name="city" required maxLength={100} autoComplete="address-level2"/></label>
          <label className="sh-order-field">Улица, дом, квартира / офис<input name="line" required maxLength={350} autoComplete="street-address"/></label>
          <label className="sh-order-field">Комментарий к адресу<input name="comment" maxLength={500} placeholder="Подъезд, этаж, ориентир"/></label>
          {addressError && <div role="alert" className="sh-note err">{addressError}</div>}
          <div style={{display:'flex',gap:8}}><button type="button" className="sh-btn soft" disabled={savingAddress} onClick={()=>setAddingAddress(false)}>Отмена</button><button className="sh-btn primary" disabled={savingAddress}>{savingAddress?'Сохраняем…':'Сохранить и выбрать'}</button></div>
        </form>}
      </>}
      {isClient && !customer?.phone && (
        <label className="sh-order-field">
          <span>Телефон для связи</span>
          <input
            type="tel"
            value={contactPhone}
            onChange={event => setContactPhone(event.target.value)}
            placeholder="+7 700 000 00 00"
            autoComplete="tel"
          />
        </label>
      )}
      {belowMin && (
        <div className="sh-note warn">
          До минимального заказа {fmtMoney(minimumOrderTotal! - cart.total)}
          <div className="sh-progress"><i style={{ width: `${Math.min(100, (cart.total / minimumOrderTotal!) * 100)}%` }} /></div>
        </div>
      )}
      {shortage && (
        <div className="sh-note err">
          Не хватает на складе: {shortage.map(s => `${s.name} (доступно ${s.available})`).join(', ')}
        </div>
      )}
      {order.isError && <div className="sh-note err">{order.error instanceof Error ? order.error.message : 'Не удалось отправить заказ. Попробуйте ещё раз.'}</div>}
      <div className="sh-total"><span className="l">Итого</span><span className="r">{fmtMoney(cart.total)}</span></div>
      {isClient ? (
        <button className="sh-btn primary lg" disabled={belowMin || needLoc || needPhone || addingAddress || savingAddress || locationsQuery.isFetching || order.isPending} onClick={() => order.mutate()}>
          {order.isPending ? 'Отправляем…' : needPhone ? 'Укажите телефон' : needLoc ? 'Выберите точку доставки' : mode === 'invoice' ? 'Отправить повторный заказ' : 'Оформить заказ'}
        </button>
      ) : (
        <>
          <a className="sh-btn lg sh-wa" href={`https://wa.me/${WA_NUMBER}?text=${waText}`} target="_blank" rel="noopener noreferrer">Заказать через WhatsApp</a>
          <Link href="/login" className="sh-btn ghost" style={{ textDecoration: 'none', marginTop: 8 }}>Войти — оптовые цены и заказ онлайн</Link>
        </>
      )}
    </>
  )

  return (
    <Sheet
      title={mode === 'invoice' ? 'Накладная повторного заказа' : 'Корзина'}
      subtitle={cart.count > 0 ? pluralGoods(cart.count) : undefined}
      label="Корзина"
      onClose={onClose}
      footer={footer}
      actions={cart.count > 0 && (
        <button className="sh-icon-btn" onClick={() => { if (confirm('Очистить корзину?')) cart.clear() }} aria-label="Очистить корзину"><IconTrash size={20} /></button>
      )}
    >
      <div className="sh-sheet-body">
        {cart.count === 0 ? (
          <div className="sh-empty">
            <div className="big">Корзина пуста</div>
            <div>Добавьте товары из каталога</div>
            <button className="sh-btn primary" onClick={onBrowse}>Перейти в каталог</button>
          </div>
        ) : (
          <div className="sh-lines">
            {cart.lines.map(l => (
              <div key={l.product.id} className="sh-line">
                <div className="sh-line-img"><ProductImage product={l.product} /></div>
                <div className="sh-line-mid">
                  <div className="sh-line-name">{l.product.name}</div>
                  {l.product.package && <div className="sh-line-sub">{l.product.package}</div>}
                  <div className="sh-line-sum">{fmtMoney(l.sum)}</div>
                  <div className="sh-line-ctrl">
                    <Stepper size="sm" tone="light" qty={l.qty} onInc={() => cart.inc(l.product)} onDec={() => cart.dec(l.product)} />
                    <button className="sh-icon-btn" onClick={() => cart.setQty(l.product, 0)} aria-label={`Удалить: ${l.product.name}`}><IconTrash size={18} /></button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  )
}
