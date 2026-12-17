'use client'

import { useState,type FormEvent } from 'react'
import { useQuery,useQueryClient } from '@tanstack/react-query'
import { useCurrentUser } from '@/entities/session'
import { CartSheet,useCart,useShopData,MyPurchases } from '@/features/shopping'
import { CabinetCatalog } from '@/features/cabinet-catalog'
import { orderKeys } from '@/entities/order'
import { UserSettingsModal } from '@/features/user-settings'
import { djangoApi,djangoJson } from '@/shared/lib/djangoApi'
import { useRouter,useSearchParams } from 'next/navigation'
import { Link } from '@/shared/lib/navigation'
import CompanyTeam from './CompanyTeam'
import styles from './cabinet.module.css'

type Address = { id: string; label: string; city: string; line: string; company: string|null }
type Section = 'catalog'|'orders'|'addresses'|'company'
const sections: {id:Section;label:string;icon:string}[] = [
  {id:'catalog',label:'Каталог',icon:'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z'},
  {id:'orders',label:'Мои заказы',icon:'M7 3h10l3 4v14H4V7z M4 7h16 M9 11h6 M9 15h6'},
  {id:'addresses',label:'Адреса доставки',icon:'M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0'},
  {id:'company',label:'Компании',icon:'M4 21V3h12v18 M16 9h4v12 M8 7h4 M8 11h4 M8 15h4 M2 21h20'},
]
function Icon({path}:{path:string}) { return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg> }
function Empty({title,description,children}:{title:string;description:string;children?:React.ReactNode}) {
  return <div className={styles.empty}><span className={styles.emptyIcon}><Icon path="M7 3h10l3 4v14H4V7z M4 7h16 M9 11h6" /></span><h3>{title}</h3><p>{description}</p>{children}</div>
}
export default function CabinetPage() {
  const {user} = useCurrentUser()
  const data = useShopData()
  const cart = useCart(data.customer?.id ?? null,data.byId,data.pricing)
  const client = useQueryClient()
  const [repeatCatalogRows,setRepeatCatalogRows] = useState<{rowId:string;quantity:number}[]>([])
  const [toast,setToast] = useState('')
  const [repeatOpen,setRepeatOpen] = useState(false)
  const params = useSearchParams()
  const router = useRouter()
  const requested = params.get('tab')
  const tab: Section = requested === 'orders' ? 'orders' : requested === 'locations' || requested === 'addresses' ? 'addresses' : requested === 'users' || requested === 'company' ? 'company' : 'catalog'
  const [settings,setSettings] = useState(requested === 'profile')
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [editing,setEditing] = useState<Address|null>(null)
  const addresses = useQuery({queryKey:['cabinet-addresses',user?.id],queryFn:() => djangoApi<{results:Address[]}>('/api/v1/auth/addresses/?page_size=100'),enabled:!!user})
  const name = user?.first_name || user?.email || 'Покупатель'
  const initials = (user?.first_name?.[0] || user?.email?.[0] || 'N').toUpperCase()
  const points = addresses.data?.results ?? []
  function go(section:Section) {setError('');setToast('');router.replace(`/cabinet?tab=${section}`,{scroll:false})}
  function repeatCatalog(rows:{rowId:string;quantity:number}[]) {
    setRepeatCatalogRows(rows);go('catalog');setToast('Заказ восстановлен в каталоге')
  }
  async function saveAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();setError('');setBusy(true)
    const form = event.currentTarget
    try {
      const address = await djangoJson<Address>(`/api/v1/auth/addresses/${editing ? editing.id+'/' : ''}`, editing ? 'PATCH' : 'POST',Object.fromEntries(new FormData(form)))
      // Update immediately even when the initial list request is still in flight.
      await client.cancelQueries({queryKey:['cabinet-addresses',user?.id]})
      client.setQueryData<{results:Address[]}>(['cabinet-addresses',user?.id],old => ({...old,results:[...(old?.results ?? []).filter(item=>item.id!==address.id),address]}))
      form.reset();setEditing(null);setToast('Адрес сохранён')
      await client.invalidateQueries({queryKey:['cabinet-addresses']})
    } catch(e) {setError((e as Error).message)} finally {setBusy(false)}
  }
  async function removeAddress(id:string) {
    setError('')
    try {await djangoJson(`/api/v1/auth/addresses/${id}/`,'DELETE');await client.invalidateQueries({queryKey:['cabinet-addresses']});if(editing?.id===id)setEditing(null)}
    catch(e) {setError((e as Error).message)}
  }
  return <div className={`sh ${styles.page}`}>
    <header className={styles.header}><div className={styles.headerInner}>
      <Link href="/" className="sh-logo">nStore</Link><span className={styles.headerLabel}>Личный кабинет</span>
      <div className={styles.headerActions}>{user?.is_superuser && <Link href="/manage" className={styles.catalogLink}>Управление магазином</Link>}<Link href="/" className={styles.catalogLink}><Icon path="M3 3h2l2 13h12l2-9H6 M10 21h.01 M18 21h.01"/>Каталог и корзина <span className={styles.count}>{cart.count}</span></Link><button className={styles.avatar} onClick={()=>setSettings(true)} aria-label="Настройки профиля">{initials}</button></div>
    </div></header>
    <div className={styles.layout}>
      <aside className={styles.sidebar}>
        <div className={styles.account}><span className={styles.accountAvatar}>{initials}</span><div><strong>{name}</strong><span>{user?.email}</span></div></div>
        <span className={styles.navLabel}>Ваш кабинет</span>
        <nav className={styles.nav} aria-label="Разделы кабинета">{sections.map(section=><button key={section.id} className={tab===section.id ? styles.active : ''} onClick={()=>go(section.id)} aria-current={tab===section.id ? 'page' : undefined}><Icon path={section.icon}/><span>{section.label}</span>{section.id==='orders' && data.orders.length>0 && <span className={styles.navCount}>{data.orders.length}</span>}</button>)}</nav>
        <div className={styles.sidebarBottom}><button className={styles.settingsButton} onClick={()=>setSettings(true)}><Icon path="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M5 3l2 2-3 5H2v4h2l3 5-2 2 M19 3l-2 2 3 5h2v4h-2l-3 5 2 2"/>Настройки и выход</button><p>Покупки и доставка —<br/>всё под рукой.</p></div>
      </aside>
      <main className={styles.main}>
        {tab!=='catalog' && <div className={styles.pageHeading}><div><span className={styles.eyebrow}>Личный кабинет</span><h1>{sections.find(item=>item.id===tab)?.label}</h1><p>{tab==='orders' ? 'История покупок, избранное и повтор заказа.' : tab==='addresses' ? 'Сохраните адреса для следующей доставки.' : 'Данные ваших компаний и доступ сотрудников.'}</p></div></div>}
        {toast && <div className={styles.notice} role="status">{toast}<button onClick={()=>setToast('')} aria-label="Закрыть уведомление">×</button></div>}
        {(error || data.error || data.ordersError || addresses.error) && <p className={styles.error} role="alert">{error || data.error?.message || data.ordersError?.message || addresses.error?.message}</p>}
        {tab==='catalog' && <section className={styles.catalogPanel}><CabinetCatalog repeatRows={repeatCatalogRows} onRepeatApplied={()=>setRepeatCatalogRows([])} onOrderCreated={()=>{void client.invalidateQueries({queryKey:orderKeys.lists()});go('orders')}}/></section>}
        {tab==='orders' && <section className={styles.purchases}>{data.isOrdersLoading ? <p className={styles.loading} role="status">Загрузка покупок…</p> : <MyPurchases isClient={true} orders={data.orders} byId={data.byId} cart={cart} onToast={setToast} onRepeat={()=>setRepeatOpen(true)} onRepeatCatalog={repeatCatalog}/>}</section>}
        {tab==='addresses' && <div className={styles.addressLayout}><section className={styles.panel}><div className={styles.panelHeader}><h2>Сохранённые адреса</h2><span className={styles.count}>{points.length}</span></div>{addresses.isLoading ? <p className={styles.loading} role="status">Загрузка…</p> : points.length ? <div className={styles.addressList}>{points.map(address=><article key={address.id} className={styles.addressCard}><span className={styles.summaryIcon}><Icon path={sections[2].icon}/></span><div className={styles.addressContent}><h3>{address.label}</h3><p>{[address.city,address.line].filter(Boolean).join(', ')}</p><div className={styles.rowActions}><button className={styles.textButton} onClick={()=>{setEditing(address);setToast('')}}>Изменить</button><button className={styles.deleteButton} onClick={()=>void removeAddress(address.id)}>Удалить</button></div></div></article>)}</div> : <Empty title="Пока нет адресов" description="Добавьте домашний или рабочий адрес с помощью формы рядом."/>}</section>
          <section className={styles.panel}><div className={styles.panelHeader}><h2>{editing ? 'Изменить адрес' : 'Новый адрес'}</h2></div><form key={editing?.id ?? 'new'} onSubmit={saveAddress} className={styles.addressForm}><label>Название<input required name="label" maxLength={100} placeholder="Например, офис" defaultValue={editing?.label}/></label><label>Город<input name="city" maxLength={100} placeholder="Ваш город" defaultValue={editing?.city}/></label><label>Адрес<input required name="line" maxLength={500} placeholder="Улица, дом, квартира" defaultValue={editing?.line}/></label><button className="sh-btn primary" disabled={busy}>{busy ? 'Сохранение…' : 'Сохранить адрес'}</button>{editing && <button className="sh-btn ghost" type="button" onClick={()=>setEditing(null)}>Отмена</button>}</form></section>
        </div>}
        {tab==='company' && <section className={styles.companyList}>{user?.companies.length ? user.companies.map(company=><article key={company.id} className={styles.panel}><div className={styles.companyHeading}><span className={styles.summaryIcon}><Icon path={sections[3].icon}/></span><div><h2>{company.name}</h2><p>БИН: {company.bin || 'не указан'}</p></div><span className={styles.status}>{company.can_order ? 'Заказ доступен' : 'Просмотр'}</span></div>{company.role==='owner' && <CompanyTeam companyId={company.id}/>}</article>) : <div className={styles.panel}><Empty title="Компании пока не подключены" description="Для подключения B2B-покупок обратитесь к менеджеру через форму на главной странице."><Link href="/" className={`sh-btn soft ${styles.autoButton}`}>На главную</Link></Empty></div>}</section>}
      </main>
    </div>
    {settings && <UserSettingsModal onClose={()=>setSettings(false)}/>}
    {repeatOpen && <CartSheet mode="invoice" cart={cart} customer={data.customer} onClose={()=>setRepeatOpen(false)} onBrowse={()=>{setRepeatOpen(false);go('catalog')}}/>}
  </div>
}
