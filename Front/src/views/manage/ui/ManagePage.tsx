'use client'

import { useEffect,useRef,useState } from 'react'
import { useQuery,useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { Link } from '@/shared/lib/navigation'
import { useCurrentUser } from '@/entities/session'
import { djangoApi,djangoJson } from '@/shared/lib/djangoApi'
import type { Customer,Overview,Product } from '../model'
import { date,money,parts } from '../model'
import ProductEditor from './ProductEditor'
import PromotionDialog from './PromotionDialog'
import CustomerDrawer from './CustomerDrawer'
import styles from './manage.module.css'

type Tab='products'|'hits'|'promotions'|'customers'|'sync'
const icons={box:'M3 7l9-5 9 5v10l-9 5-9-5V7zm0 0 9 5 9-5M12 12v10M7 4l10 6',users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',star:'m12 3 2.8 5.7 6.3.9-4.6 4.4 1.1 6.3-5.6-3-5.6 3 1.1-6.3L3 9.6l6.2-.9L12 3Z',tag:'M20 13 13 20 4 11V4h7l9 9ZM8 8h.01',sync:'M20 7a8 8 0 0 0-14-2L3 8m0-5v5h5M4 17a8 8 0 0 0 14 2l3-3m0 5v-5h-5',arrow:'M7 17 17 7M7 7h10v10',search:'m21 21-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',edit:'m15 4 5 5M4 20l5-1L21 7a2 2 0 0 0-5-5L4 14v6Z',check:'m5 12 4 4L19 6',more:'M5 12h.01M12 12h.01M19 12h.01'}
function Icon({name,size=20}:{name:keyof typeof icons;size?:number}){return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]}/></svg>}
const tabs:{id:Tab;title:string;icon:keyof typeof icons}[]=[{id:'products',title:'Товары',icon:'box'},{id:'customers',title:'Клиенты',icon:'users'},{id:'promotions',title:'Акции',icon:'tag'},{id:'hits',title:'Хиты продаж',icon:'star'},{id:'sync',title:'Обновление из 1С',icon:'sync'}]

export default function ManagePage(){
  const {user,loading,error}=useCurrentUser();const router=useRouter()
  useEffect(()=>{if(!loading&&!error&&!user)router.replace('/login?next=/manage')},[loading,error,user,router])
  if(loading)return <div className={styles.gate}>Проверяем доступ…</div>
  if(error)return <div className={styles.gate} role="alert">Не удалось проверить доступ.</div>
  if(!user)return <div className={styles.gate}>Переходим ко входу…</div>
  if(!user.is_superuser)return <div className={styles.gate}><h1>Доступ ограничен</h1><p>Раздел доступен только суперпользователю.</p><Link href="/cabinet">Вернуться в кабинет</Link></div>
  return <Dashboard email={user.email}/>
}

function Dashboard({email}:{email:string}){
  const client=useQueryClient();const menuRef=useRef<HTMLDetailsElement|null>(null)
  const [tab,setTab]=useState<Tab>('products'),[search,setSearch]=useState(''),[query,setQuery]=useState(''),[status,setStatus]=useState(''),[category,setCategory]=useState(''),[photos,setPhotos]=useState(''),[page,setPage]=useState(1),[pageSize,setPageSize]=useState(20)
  const [editing,setEditing]=useState<Product|null>(null),[selectedCustomer,setSelectedCustomer]=useState<Customer|null>(null),[promotion,setPromotion]=useState<Product|null|undefined>(undefined),[busy,setBusy]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('')
  useEffect(()=>{const timer=setTimeout(()=>{setQuery(search);setPage(1)},300);return()=>clearTimeout(timer)},[search])
  const overview=useQuery({queryKey:['manage-overview'],queryFn:()=>djangoApi<Overview>('/api/v1/manage/overview/',{cache:'no-store'}),refetchInterval:6000,retry:false})
  const params=new URLSearchParams({page:String(page),page_size:String(pageSize),search:query});if(photos)params.set('has_photo',photos);if(status)params.set('status',status);if(category)params.set('category',category);if(tab==='promotions')params.set('promotions','1');if(tab==='hits')params.set('hits','1')
  const productTab=['products','promotions','hits'].includes(tab)
  const products=useQuery({queryKey:['manage-products',params.toString()],queryFn:()=>djangoApi<{count:number;results:Product[]}>(`/api/v1/manage/products/?${params}`,{cache:'no-store'}),enabled:productTab,retry:false})
  const customerParams=new URLSearchParams({page:String(page),page_size:String(pageSize),search:query})
  const customers=useQuery({queryKey:['manage-customers',customerParams.toString()],queryFn:()=>djangoApi<{count:number;results:Customer[]}>(`/api/v1/manage/customers/?${customerParams}`,{cache:'no-store'}),enabled:tab==='customers',retry:false})
  const info=overview.data,counts=info?.counts,activeFilters=[query&&`Поиск: ${query}`,category&&`Категория: ${info?.categories.find(c=>c.id===category)?.name}`,status&&`Видимость: ${{published:'опубликован',draft:'черновик',archived:'скрыт'}[status]}`,photos&&`Фото: ${photos==='1'?'есть':'нет'}`].filter(Boolean) as string[]
  const running=info?.runs.find(r=>r.id===info.active_sync_id&&['queued','running'].includes(r.status))
  async function refresh(){await Promise.all([client.invalidateQueries({queryKey:['manage-products']}),client.invalidateQueries({queryKey:['manage-customers']}),client.invalidateQueries({queryKey:['manage-overview']}),client.invalidateQueries({queryKey:['shop-products']})])}
  function resetFilters(){setSearch('');setQuery('');setCategory('');setStatus('');setPhotos('');setPage(1)}
  function selectTab(value:Tab){
    if((tab==='customers') !== (value==='customers')) resetFilters()
    setTab(value);setPage(1);setError('');setNotice('')}
  async function action(key:string,operation:()=>Promise<unknown>,message:string){setBusy(key);setError('');setNotice('');try{await operation();await refresh();setNotice(message)}catch(e){setError((e as Error).message)}finally{setBusy('')}}
  function saved(message:string){setEditing(null);setPromotion(undefined);setNotice(message);void refresh()}
  return <div className={styles.app}>
    <aside className={styles.sidebar}><Link href="/" className={styles.brand}>nStore<span>УПРАВЛЕНИЕ</span></Link><nav aria-label="Панель управления">
      {(['products','customers'] as const).map(group=>{
        const active=(group==='customers')===(tab==='customers')
        return <div key={group}>
          <button className={styles.group} aria-expanded={active} onClick={()=>selectTab(group)}>
            <Icon name={group==='products'?'box':'users'}/>{group==='products'?'Товары':'Клиенты'}<span>{active?'⌄':'›'}</span>
          </button>
          {active&&<div className={styles.submenu}>
            {tabs.filter(item=>(item.id==='customers')===(group==='customers')).map(item=>
              <button key={item.id} aria-current={tab===item.id?'page':undefined} className={tab===item.id?styles.navActive:''} onClick={()=>selectTab(item.id)}>
                {item.id==='products'?'Все товары':item.id==='customers'?'Все клиенты':item.title}
                {item.id==='hits'&&<em>{counts?.hits??0}/10</em>}
              </button>)}
          </div>}
        </div>
      })}
    </nav><div className={styles.sidebarBottom}><Link href="/" target="_blank">Открыть магазин <Icon name="arrow" size={16}/></Link><div className={styles.identity}><span>{email[0].toUpperCase()}</span><small>{email}</small></div></div></aside>
    <div className={styles.main}><header className={styles.topbar}><span>Управление <b>/</b> {tabs.find(t=>t.id===tab)?.title}</span><Link href="/" target="_blank">На сайт <Icon name="arrow" size={15}/></Link></header><main className={styles.content}>
      <div className={styles.heading}><div><h1>{tab==='products'?'Товары':tab==='customers'?'Клиенты':tab==='promotions'?'Акции':tab==='hits'?'Хиты продаж':'Обновление из 1С'}</h1>{tab==='products'&&<span className={styles.count}>{products.data?.count??counts?.total??'—'} товаров</span>}{tab==='customers'&&<span className={styles.count}>Всего {customers.data?.count??'—'}</span>}{tab==='hits'&&<span className={styles.count}>{counts?.hits??0} из 10</span>}{tab==='promotions'&&<span className={styles.count}>{products.data?.count??0} из 5</span>}</div>{tab==='promotions'?<button className={styles.primary} onClick={()=>setPromotion(null)}>Добавить товар в акцию</button>:<button className={styles.iconRefresh} onClick={()=>void refresh()} aria-label="Обновить данные" title="Обновить данные"><Icon name="sync" size={18}/></button>}</div>
      {(error||overview.error||products.error&&productTab||customers.error&&tab==='customers')&&<div className={styles.error} role="alert">{error||(overview.error as Error)?.message||(products.error as Error)?.message||(customers.error as Error)?.message}</div>}{notice&&<div className={styles.success}><Icon name="check" size={17}/>{notice}</div>}
      {productTab?<section className={styles.panel} aria-label="Список товаров">
        <div className={styles.filters}><label className={styles.search}><Icon name="search" size={18}/><input aria-label="Поиск товаров" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Название или артикул"/></label><select aria-label="Категория" value={category} onChange={e=>{setCategory(e.target.value);setPage(1)}}><option value="">Все категории</option>{info?.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><select aria-label="Видимость" value={status} onChange={e=>{setStatus(e.target.value);setPage(1)}}><option value="">Любая видимость</option><option value="published">Опубликован</option><option value="draft">Черновик</option><option value="archived">Скрыт</option></select><select aria-label="Наличие фото" value={photos} onChange={e=>{setPhotos(e.target.value);setPage(1)}}><option value="">Любое фото</option><option value="1">Есть фото</option><option value="0">Без фото</option></select></div>
        {activeFilters.length>0&&<div className={styles.filterChips}>{activeFilters.map(item=><span key={item}>{item}</span>)}<button onClick={resetFilters}>Сбросить всё</button></div>}
        <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>Товар</th><th>Цена</th><th>Остаток</th><th>Видимость</th><th>Действия</th></tr></thead><tbody>{products.data?.results.map(product=>{const variant=product.variants[0],photo=variant?.images.find(i=>i.is_primary)?.url||variant?.images[0]?.url,published=product.status==='published';return <tr key={product.id}><td><button className={styles.productInfo} onClick={()=>setEditing(product)}>{photo?<img src={photo} alt=""/>:<span className={styles.placeholder}><Icon name="box"/></span>}<span><strong>{product.title}</strong><small>Арт. {variant?.sku||'не указан'} · {product.category_name}</small>{product.promotion_slot&&<em className={styles.promoBadge}>В акции</em>}</span></button></td><td><div className={styles.priceCell}>{product.promotion_price?<><strong>{money(product.promotion_price)}</strong><del>{money(variant?.retail_price_override??variant?.source_price??variant?.price??null)}</del></>:<strong>{money(variant?.price??null)}</strong>}{variant?.retail_price_override!=null&&<small>Ручная цена</small>}</div></td><td><strong className={styles.stock}>{variant?.stock==null?'—':Number(variant.stock)} <small>{variant?.unit}</small></strong></td><td><div className={styles.visibility}><button type="button" role="switch" aria-checked={published} className={`${styles.toggle} ${published?styles.toggleOn:''}`} disabled={!!busy||(!published&&!product.has_photo)} onClick={()=>void action(product.id,()=>djangoJson(`/api/v1/manage/products/${product.id}/`,'PATCH',{status:published?'archived':'published'}),published?'Товар скрыт':'Товар опубликован')}/><span>{published?'Опубликован':product.status==='draft'?'Черновик':'Скрыт'}</span></div></td><td><div className={styles.actions}><button className={styles.editButton} onClick={()=>setEditing(product)}><Icon name="edit" size={16}/>Редактировать</button><details ref={element=>{if(element?.open)menuRef.current=element}} className={styles.rowMenu}><summary aria-label="Дополнительные действия"><Icon name="more" size={18}/></summary><div><button onClick={()=>{setPromotion(product);menuRef.current?.removeAttribute('open')}}>{product.promotion_slot?'Изменить цену по акции':'Добавить в акцию'}</button><button disabled={!!busy||(!product.hit_slot&&(counts?.hits??0)>=10)} onClick={()=>void action(product.id,()=>djangoJson(`/api/v1/manage/products/${product.id}/`,'PATCH',{is_hit:product.hit_slot==null}),product.hit_slot?'Убран из хитов':'Добавлен в хиты')}>{product.hit_slot?'Убрать из хитов':'Добавить в хиты'}</button>{product.promotion_slot&&<button className={styles.dangerAction} onClick={()=>void action(product.id,()=>djangoJson(`/api/v1/manage/products/${product.id}/`,'PATCH',{promotion_price:null}),'Акция завершена')}>Завершить акцию</button>}</div></details></div></td></tr>})}</tbody></table></div>
        {products.isLoading&&<div className={styles.empty}>Загружаем товары…</div>}{!products.isLoading&&products.data?.results.length===0&&<div className={styles.empty}><h3>Товары не найдены</h3><p>Измените поиск или фильтры.</p></div>}
        <footer className={styles.pagination}><span>{products.data?.count?`${(page-1)*pageSize+1}–${Math.min(page*pageSize,products.data.count)} из ${products.data.count}`:'0 товаров'}</span><label>На странице <select value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));setPage(1)}}><option>20</option><option>50</option><option>100</option></select></label><div><button disabled={page===1} onClick={()=>setPage(p=>p-1)}>←</button><span>{page}</span><button disabled={!products.data||page*pageSize>=products.data.count} onClick={()=>setPage(p=>p+1)}>→</button></div></footer>
      </section>:tab==='customers'?<section className={styles.panel} aria-label="Список клиентов">
        <div className={styles.customerFilters}><label className={styles.search}><Icon name="search" size={18}/><input aria-label="Поиск клиентов" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Имя, email, телефон, адрес или компания"/></label></div>
        <div className={styles.tableWrap}><table className={`${styles.table} ${styles.customerTable}`}><thead><tr><th>Клиент</th><th>Телефон</th><th>Адреса</th><th>Заказы</th><th>Сумма заказов</th><th>Регистрация</th></tr></thead><tbody>{customers.data?.results.map(customer=><tr key={customer.id} onClick={()=>setSelectedCustomer(customer)}><td><button className={styles.customerName}><span>{(customer.full_name||customer.email)[0].toUpperCase()}</span><span><strong>{customer.full_name||'Имя не указано'}</strong><small>{customer.email}</small></span></button></td><td>{customer.phone||'—'}</td><td>{customer.addresses_count}</td><td>{customer.orders_count}</td><td><strong>{customer.orders_total?money(customer.orders_total):'—'}</strong></td><td>{date(customer.date_joined)}</td></tr>)}</tbody></table></div>
        {customers.isLoading&&<div className={styles.empty}>Загружаем клиентов…</div>}{!customers.isLoading&&customers.data?.results.length===0&&<div className={styles.empty}><h3>Клиенты не найдены</h3><p>Измените поисковый запрос.</p></div>}
        <footer className={styles.pagination}><span>{customers.data?.count?`${(page-1)*pageSize+1}–${Math.min(page*pageSize,customers.data.count)} из ${customers.data.count}`:'0 клиентов'}</span><label>На странице <select value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));setPage(1)}}><option>20</option><option>50</option><option>100</option></select></label><div><button disabled={page===1} onClick={()=>setPage(p=>p-1)}>←</button><span>{page}</span><button disabled={!customers.data||page*pageSize>=customers.data.count} onClick={()=>setPage(p=>p+1)}>→</button></div></footer>
      </section>:<SyncPanel info={info} running={running} busy={busy} action={action}/>} </main></div>
    {editing&&<ProductEditor key={editing.id} product={editing} categories={info?.categories??[]} onClose={()=>setEditing(null)} onSaved={()=>saved('Изменения товара сохранены')}/>}
    {promotion!==undefined&&<PromotionDialog initialProduct={promotion} onClose={()=>setPromotion(undefined)} onSaved={()=>saved(promotion?.promotion_slot?'Цена по акции изменена':'Товар добавлен в акцию')}/>}
    {selectedCustomer&&<CustomerDrawer customer={selectedCustomer} onClose={()=>setSelectedCustomer(null)}/>}
  </div>
}

function SyncPanel({info,running,busy,action}:{info:Overview|undefined;running:Overview['runs'][number]|undefined;busy:string;action:(key:string,operation:()=>Promise<unknown>,message:string)=>Promise<void>}){
  return <><section className={`${styles.panel} ${styles.syncPanel}`}><div className={styles.panelTitle}><div><h2>Обновление данных</h2><p>Каталог, цены, остатки и фотографии из 1С.</p></div><span className={info?.onec_configured?styles.connected:styles.disconnected}>{info?.onec_configured?'Подключение настроено':'Не настроено'}</span></div>{running&&<div className={styles.notice}>Обновление выполняется…</div>}<div className={styles.syncActions}>{[{title:'Полное обновление',parts:['catalog','prices','stock','images']},{title:'Каталог',parts:['catalog']},{title:'Цены',parts:['prices']},{title:'Остатки',parts:['stock']},{title:'Фотографии',parts:['images']}].map((item,i)=><button key={item.title} className={i===0?styles.fullSync:styles.syncAction} disabled={!!busy||!!running||!info?.onec_configured} onClick={()=>void action('sync',()=>djangoJson('/api/v1/manage/sync/','POST',{parts:item.parts}),'Обновление поставлено в очередь')}><Icon name="sync"/><strong>{item.title}</strong></button>)}</div></section><section className={styles.panel}><div className={styles.panelTitle}><div><h2>История обновлений</h2><p>Последние запуски</p></div></div><div className={styles.history}>{info?.runs.map(run=><div className={styles.run} key={run.id}><div><strong>{run.requested_parts.map(p=>parts[p]||p).join(' · ')||'Обновление'}</strong><small>{date(run.created_at)}</small></div><span>{({queued:'В очереди',running:'Выполняется',succeeded:'Завершено',failed:'Ошибка'} as const)[run.status]}</span></div>)}</div></section></>
}
