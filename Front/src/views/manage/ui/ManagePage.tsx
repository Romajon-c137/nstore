'use client'

import { useEffect,useState } from 'react'
import { useQuery,useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { Link } from '@/shared/lib/navigation'
import { useCurrentUser } from '@/entities/session'
import { djangoApi,djangoJson } from '@/shared/lib/djangoApi'
import type { Overview,Product } from '../model'
import { date,money,parts } from '../model'
import ProductEditor from './ProductEditor'
import styles from './manage.module.css'

type Tab='products'|'hits'|'sync'
const icons={box:'M3 7l9-5 9 5v10l-9 5-9-5V7zm0 0 9 5 9-5M12 12v10M7 4l10 6',star:'m12 3 2.8 5.7 6.3.9-4.6 4.4 1.1 6.3-5.6-3-5.6 3 1.1-6.3L3 9.6l6.2-.9L12 3Z',sync:'M20 7a8 8 0 0 0-14-2L3 8m0-5v5h5M4 17a8 8 0 0 0 14 2l3-3m0 5v-5h-5',arrow:'M7 17 17 7M7 7h10v10',search:'m21 21-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',edit:'m15 4 5 5M4 20l5-1L21 7a2 2 0 0 0-5-5L4 14v6Z',eye:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',check:'m5 12 4 4L19 6'}
function Icon({name,size=20}:{name:keyof typeof icons;size?:number}) {return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]}/></svg>}
const tabs:{id:Tab;title:string;icon:keyof typeof icons}[]=[{id:'products',title:'Товары',icon:'box'},{id:'hits',title:'Хиты продаж',icon:'star'},{id:'sync',title:'Обновление из 1С',icon:'sync'}]

export default function ManagePage() {
  const {user,loading,error:authError}=useCurrentUser()
  const router=useRouter()
  useEffect(()=>{if(!loading&&!authError&&!user)router.replace('/login?next=/manage')},[loading,authError,user,router])
  if(loading)return <div className={styles.gate} role="status">Проверяем доступ…</div>
  if(authError)return <div className={styles.gate} role="alert">Не удалось проверить доступ. Обновите страницу.</div>
  if(!user)return <div className={styles.gate} role="status">Переходим ко входу…</div>
  if(!user.is_superuser)return <div className={styles.gate}><h1>Доступ ограничен</h1><p>Эта панель доступна только суперпользователю магазина.</p><Link href="/cabinet">Вернуться в кабинет</Link></div>
  return <Dashboard email={user.email}/>
}

function Dashboard({email}:{email:string}) {
  const client=useQueryClient()
  const [tab,setTab]=useState<Tab>('products')
  const [search,setSearch]=useState('')
  const [query,setQuery]=useState('')
  const [status,setStatus]=useState('')
  const [category,setCategory]=useState('')
  const [page,setPage]=useState(1)
  const [pageSize,setPageSize]=useState(20)
  const [photos,setPhotos]=useState('')
  const [editing,setEditing]=useState<Product|null>(null)
  const [busy,setBusy]=useState('')
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  useEffect(()=>{const timer=setTimeout(()=>{setQuery(search);setPage(1)},300);return()=>clearTimeout(timer)},[search])
  const overview=useQuery({queryKey:['manage-overview'],queryFn:()=>djangoApi<Overview>('/api/v1/manage/overview/',{cache:'no-store'}),refetchInterval:6000,retry:false})
  const params=new URLSearchParams({page:String(page),page_size:String(pageSize),search:query})
  if(photos)params.set('has_photo',photos)
  if(status)params.set('status',status)
  if(category)params.set('category',category)
  if(tab==='hits')params.set('hits','1')
  const products=useQuery({queryKey:['manage-products',params.toString()],queryFn:()=>djangoApi<{count:number;results:Product[]}>(`/api/v1/manage/products/?${params}`,{cache:'no-store'}),enabled:tab!=='sync',retry:false})
  const info=overview.data
  const running=info?.runs.find(r=>r.id===info.active_sync_id&&['queued','running'].includes(r.status)&&Date.now()-new Date(r.started_at).getTime()<18*60*1000)
  async function refresh(){await Promise.all([client.invalidateQueries({queryKey:['manage-products']}),client.invalidateQueries({queryKey:['manage-overview']}),client.invalidateQueries({queryKey:['shop-products']})])}
  async function action(key:string,operation:()=>Promise<unknown>,message:string) {
    setBusy(key);setError('');setNotice('')
    try{await operation();await refresh();setNotice(message)}catch(e){setError((e as Error).message)}finally{setBusy('')}
  }
  function selectTab(value:Tab){setTab(value);setPage(1);setSearch('');setQuery('');setCategory('');setStatus('');setPhotos('');setError('');setNotice('')}
  const counts=info?.counts
  return <div className={styles.app}>
    <aside className={styles.sidebar}>
      <Link href="/" className={styles.brand}>nStore<span>УПРАВЛЕНИЕ МАГАЗИНОМ</span></Link>
      <div className={styles.workspace}><span className={styles.workspaceIcon}>N</span><div><strong>Магазин nStore</strong><small><i/> Сайт работает</small></div></div>
      <span className={styles.navCaption}>МАГАЗИН</span>
      <nav aria-label="Панель управления">{tabs.map(item=><button key={item.id} className={tab===item.id?styles.navActive:''} onClick={()=>selectTab(item.id)} aria-current={tab===item.id?'page':undefined}><Icon name={item.icon}/><span>{item.title}</span>{item.id==='hits'&&<em>{counts?.hits??0}/10</em>}</button>)}</nav>
      <div className={styles.sidebarBottom}><Link href="/" target="_blank">Открыть магазин <Icon name="arrow" size={17}/></Link><Link href="/admin/">Django Admin <Icon name="arrow" size={17}/></Link><Link href="/cabinet">Личный кабинет <Icon name="arrow" size={17}/></Link><div className={styles.identity}><span>{email[0].toUpperCase()}</span><div><strong>Суперадминистратор</strong><small>{email}</small></div></div></div>
    </aside>
    <div className={styles.main}>
      <header className={styles.topbar}><span>Панель управления <b>/</b> {tabs.find(t=>t.id===tab)?.title}</span><Link href="/" target="_blank">Перейти на сайт <Icon name="arrow" size={16}/></Link></header>
      <main className={styles.content}>
        <div className={styles.heading}><div><span className={styles.eyebrow}>ВАШ МАГАЗИН ПОД КОНТРОЛЕМ</span><h1>{tab==='products'?'Управление товарами':tab==='hits'?'Хиты продаж':'Обновление из 1С'}</h1><p>{tab==='products'?'Ассортимент, видимость и детали карточек — в одном месте.':tab==='hits'?'Выберите до 10 товаров, которые получат отметку «Хит» на витрине.':'Обновляйте каталог и следите за результатами синхронизации.'}</p></div><button className={styles.secondary} onClick={()=>void refresh()} disabled={overview.isFetching||products.isFetching}><Icon name="sync" size={17}/>Обновить данные</button></div>
        <div className={styles.metrics}>
          {[{label:'Всего товаров',value:counts?.total,icon:'box' as const,caption:'Включая черновики и скрытые'}, {label:'Опубликовано',value:counts?.published,icon:'eye' as const,caption:'Видны при наличии остатка'}, {label:'Скрыто и в черновиках',value:counts?.hidden,icon:'box' as const,caption:'Не отображаются покупателям'}, {label:'Хиты продаж',value:counts?.hits,icon:'star' as const,caption:'Можно выбрать до 10 товаров'}].map((metric,i)=><div key={metric.label} className={`${styles.metric} ${i===3?styles.hitMetric:''}`}><div><span>{metric.label}</span><Icon name={metric.icon}/></div><strong>{metric.value?.toLocaleString('ru-RU')??'—'}{i===3&&<small> / 10</small>}</strong><p>{metric.caption}</p></div>)}
        </div>
        {(error||overview.error||products.error&&tab!=='sync')&&<div className={styles.error} role="alert">{error||(overview.error as Error)?.message||(products.error as Error)?.message}</div>}
        {notice&&<div className={styles.success} role="status"><Icon name="check" size={18}/>{notice}</div>}
        {tab!=='sync'?<section className={styles.panel} aria-label="Список товаров">
          <div className={styles.panelTitle}><div><h2>{tab==='hits'?'Выбранные хиты':'Все товары'} <span>{products.data?.count??'—'}</span></h2><p>{tab==='hits'?'Снимите звёздочку, чтобы освободить место для нового хита.':'Найдите товар по названию или артикулу.'}</p></div>{tab==='hits'&&<button className={styles.primary} onClick={()=>selectTab('products')}>Выбрать товары</button>}</div>
          <div className={styles.filters}>
            <label className={styles.search}><Icon name="search" size={19}/><input aria-label="Поиск товаров" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Поиск по названию или артикулу…"/></label>
            <select aria-label="Категория" value={category} onChange={e=>{setCategory(e.target.value);setPage(1)}}><option value="">Все категории</option>{info?.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
            <select aria-label="Видимость" value={status} onChange={e=>{setStatus(e.target.value);setPage(1)}}><option value="">Любая видимость</option><option value="published">Опубликованные</option><option value="draft">Черновики</option><option value="archived">Скрытые</option></select>
            <select aria-label="Фотографии" value={photos} onChange={e=>{setPhotos(e.target.value);setPage(1)}}><option value="">Все фотографии</option><option value="1">С фотографией</option><option value="0">Без фотографии</option></select>
          </div>
          <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>Товар</th><th>Цена / остаток</th><th>Видимость</th><th>Хит</th><th><span className={styles.srOnly}>Редактирование</span></th></tr></thead><tbody>
            {products.data?.results.map(product=>{const variant=product.variants[0];const photo=variant?.images.find(i=>i.is_primary)?.url||variant?.images[0]?.url;const published=product.status==='published';const hasStock=product.variants.some(v=>v.is_active&&Number(v.stock)>0&&v.images.some(image=>image.url));return <tr key={product.id}>
              <td><button className={styles.productInfo} onClick={()=>setEditing(product)}>{photo?<img src={photo} alt="" loading="lazy" onError={e=>{e.currentTarget.style.visibility='hidden'}}/>:<span className={styles.placeholder}><Icon name="box" size={24}/></span>}<span><strong>{product.title}</strong><small>{variant?.sku||'Без артикула'} <b>·</b> {product.category_name}</small>{product.variants.length>1&&<small>{product.variants.length} варианта</small>}</span></button></td>
              <td><strong className={styles.price}>{money(variant?.price??null)}</strong><small className={styles.subline}>{variant?.stock==null?'Остаток неизвестен':`${Number(variant.stock)} ${variant.unit} в наличии`}</small>{variant?.retail_price_override!=null&&<span className={styles.manualBadge}>Ручная цена</span>}</td>
              <td><div className={styles.visibility}><button type="button" role="switch" aria-checked={published} aria-label={`Показывать товар: ${product.title}`} className={`${styles.toggle} ${published?styles.toggleOn:''}`} disabled={!!busy||(!published&&!product.has_photo)} title={!product.has_photo?'Сначала добавьте фотографию':undefined} onClick={()=>void action(product.id,()=>djangoJson(`/api/v1/manage/products/${product.id}/`,'PATCH',{status:published?'archived':'published'}),published?'Товар скрыт с витрины':'Товар опубликован')}/><span><strong>{published?'Опубликован':product.status==='draft'?'Черновик':'Скрыт'}</strong><small>{!product.has_photo?'Нет фото — скрыт':published?(hasStock?'Есть на витрине':'Нет остатка для показа'):'Не виден покупателям'}</small></span></div></td>
              <td><button className={`${styles.starButton} ${product.hit_slot?styles.starOn:''}`} aria-label={`${product.hit_slot?'Убрать из хитов':'Отметить как хит'}: ${product.title}`} aria-pressed={product.hit_slot!=null} disabled={!!busy||(!product.hit_slot&&(counts?.hits??0)>=10)} title={product.hit_slot?'Убрать из хитов':(counts?.hits??0)>=10?'Уже выбрано 10 хитов':'Отметить как хит'} onClick={()=>void action(product.id,()=>djangoJson(`/api/v1/manage/products/${product.id}/`,'PATCH',{is_hit:product.hit_slot==null}),product.hit_slot?'Отметка «Хит» снята':'Товар добавлен в хиты')}><Icon name="star" size={21}/></button></td>
              <td><button className={styles.editButton} onClick={()=>setEditing(product)} aria-label={`Редактировать: ${product.title}`}><Icon name="edit" size={18}/></button></td>
            </tr>})}
          </tbody></table></div>
          {products.isLoading&&<div className={styles.empty} role="status">Загружаем товары…</div>}
          {!products.isLoading&&products.data?.results.length===0&&<div className={styles.empty}><Icon name={tab==='hits'?'star':'search'} size={36}/><h3>{tab==='hits'?'Хиты пока не выбраны':'Товары не найдены'}</h3><p>{tab==='hits'?'Перейдите в товары и отметьте нужные позиции звёздочкой.':'Попробуйте другой запрос или измените фильтры.'}</p></div>}
          <footer className={styles.pagination}><span>{products.data?.count?`${(page-1)*pageSize+1}–${Math.min(page*pageSize,products.data.count)} из ${products.data.count}`:'0 товаров'}</span><label className={styles.pageSize}>Показывать <select aria-label="Товаров на странице" value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));setPage(1)}}>{[20,50,100].map(size=><option key={size} value={size}>{size}</option>)}</select></label><div><button className={styles.secondary} disabled={page===1||products.isFetching} onClick={()=>setPage(p=>p-1)}>← Назад</button><span>{page}</span><button className={styles.secondary} disabled={!products.data||page*pageSize>=products.data.count||products.isFetching} onClick={()=>setPage(p=>p+1)}>Далее →</button></div></footer>
        </section>:<>
          <section className={`${styles.panel} ${styles.syncPanel}`}><div className={styles.panelTitle}><div><span className={styles.eyebrow}>ПОДКЛЮЧЕНИЕ К 1С</span><h2>Актуальные данные магазина</h2><p>Выберите, что нужно обновить. Магазин продолжит работать во время импорта.</p></div><span className={info?.onec_configured?styles.connected:styles.disconnected}>{info?.onec_configured?'Подключение настроено':'Подключение не настроено'}</span></div>
            <div className={styles.syncMeta}><span>Остатки проверены <strong>{date(info?.last_stock_at??null)}</strong></span><span>Ручные правки <strong>Сохраняются при импорте</strong></span></div>
            {running&&<div className={styles.notice} role="status"><Icon name="sync" size={18}/> {running.status==='queued'?'Обновление ожидает запуска…':'Обновление выполняется…'} Результат появится в истории ниже.</div>}
            <div className={styles.syncActions}>{[{title:'Полное обновление',text:'Каталог, цены, остатки и фотографии',parts:['catalog','prices','stock','images']},{title:'Каталог товаров',text:'Новые товары и данные номенклатуры',parts:['catalog']},{title:'Обновить цены',text:'Актуальные прайсы из 1С',parts:['prices']},{title:'Обновить остатки',text:'Наличие на выбранных складах',parts:['stock']},{title:'Обновить фотографии',text:'Фотографии из подключённого источника',parts:['images']}].map((item,i)=><button key={item.title} className={i===0?styles.fullSync:styles.syncAction} disabled={!!busy||!!running||!info?.onec_configured} onClick={()=>void action('sync',()=>djangoJson('/api/v1/manage/sync/','POST',{parts:item.parts}),'Обновление передано в очередь. Следите за ходом в истории.')}><Icon name={i===0?'sync':'arrow'} size={21}/><strong>{item.title}</strong><small>{item.text}</small></button>)}</div>
            <p className={styles.hint}>Новые товары из 1С создаются как черновики. Публикацией и отметками «Хит» управляете вы. Импорт не изменяет данные в самой 1С.</p>
          </section>
          <section className={`${styles.panel} ${styles.schedule}`}><div><h2>Автоматическое обновление</h2><p>{info?.schedule_enabled?`Остатки — каждые ${Math.round(info.stock_interval_seconds/60)} мин. Каталог и цены — каждые ${Math.round(info.catalog_interval_seconds/60)} мин.`:'Расписание на сервере ещё не включено.'}</p><small>Отключение не прерывает уже запущенную задачу.</small></div><button type="button" role="switch" aria-label="Автоматическое обновление из 1С" aria-checked={!!info?.automatic_sync_enabled&&!!info?.schedule_enabled} disabled={!!busy||!info?.schedule_enabled} className={`${styles.toggle} ${info?.automatic_sync_enabled&&info?.schedule_enabled?styles.toggleOn:''}`} onClick={()=>void action('schedule',()=>djangoJson('/api/v1/manage/overview/','PATCH',{automatic_sync_enabled:!info?.automatic_sync_enabled}),'Настройки автообновления сохранены')}/></section>
          <section className={styles.panel}><div className={styles.panelTitle}><div><h2>История обновлений</h2><p>Последние 15 запусков: вручную и по расписанию.</p></div></div>
            <div className={styles.history}>{info?.runs.length?info.runs.map(run=><div key={run.id} className={styles.run}><div className={styles.runMain}><span className={`${styles.runIcon} ${run.status==='succeeded'?styles.runGood:run.status==='failed'?styles.runBad:''}`}><Icon name={run.status==='succeeded'?'check':'sync'} size={19}/></span><div><strong>{run.requested_parts.length?run.requested_parts.map(p=>parts[p]||p).join(' · '):'Обновление из 1С'}</strong><small>{date(run.created_at)} · {run.kind==='onec_auto'?'По расписанию':run.kind==='onec_manual'?'Ручной запуск':'Системный запуск'}</small></div><span className={`${styles.runStatus} ${run.status==='failed'?styles.runBad:''}`}>{{queued:'В очереди',running:'Выполняется',succeeded:'Завершено',failed:'Ошибка'}[run.status]}</span></div>{run.error&&<p className={styles.runError}>{run.error}</p>}{Object.keys(run.counters).length>0&&<details className={styles.runDetails}><summary>Результаты обновления</summary>{Object.entries(run.counters).map(([name,values])=><div key={name}><strong>{parts[name]||name}</strong><span>{Object.entries(values).map(([key,value])=>`${({created:'создано',updated:'обновлено',seen:'проверено',archived:'отключено',cleared:'сброшено',zeroed:'обнулено',downloaded:'загружено',skipped:'пропущено',failed:'ошибок',missing_variants:'без соответствия'} as Record<string,string>)[key]||key}: ${value}`).join(' · ')}</span></div>)}</details>}</div>):<div className={styles.empty}>История обновлений пока пуста.</div>}</div>
          </section>
        </>}
        <div className={styles.bottomNote}>nStore · Панель управления магазином <span>Только для суперпользователей</span></div>
      </main>
    </div>
    {editing&&<ProductEditor key={editing.id} product={editing} categories={info?.categories??[]} onClose={()=>setEditing(null)} onSaved={()=>{setEditing(null);setNotice('Изменения товара сохранены');void refresh()}}/>}
  </div>
}
