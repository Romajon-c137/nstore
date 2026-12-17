'use client'

import dataJson from '../model/catalog-data.json'
import type { CabinetCatalogBrand,CabinetCatalogData,CabinetCatalogSelection,CatalogCell,CatalogImage } from '../model/types'
import { djangoApi,djangoJson } from '@/shared/lib/djangoApi'
import { useEffect,useMemo,useRef,useState } from 'react'

const data = dataJson as CabinetCatalogData
const GROUPED = new Set(['brand-13','brand-17','brand-21','brand-22','brand-26','brand-27'])
const money = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:0})
const normalize = (value:string) => value.toLocaleLowerCase('ru').replaceAll('ё','е')

type ApiOrder = { number:string }
type CatalogRow = { brand:CabinetCatalogBrand;id:string;legacyId:string;cells:CatalogCell[] }

function Image({image,className}:{image:CatalogImage;className:string}) {
  return <img className={className} src={image.src} width={image.width ?? undefined} height={image.height ?? undefined} alt={image.alt}/>
}

function CellText({cell}:{cell:CatalogCell}) {
  const lines = cell.text.split('\n')
  return <>{lines.map((line,index)=><span key={index}>{index>0 && <br/>}{line}</span>)}</>
}

async function sliceProductPhoto(image:CatalogImage,rowCount:number,brandId:string):Promise<(string|null)[]> {
  const source = new window.Image()
  source.src=image.src
  await source.decode()
  const canvas=document.createElement('canvas')
  canvas.width=source.naturalWidth;canvas.height=source.naturalHeight
  const context=canvas.getContext('2d',{willReadFrequently:true})
  if (!context) return Array(rowCount).fill(null)
  context.drawImage(source,0,0)
  const pixels=context.getImageData(0,0,canvas.width,canvas.height).data
  const ink:number[]=[]
  for(let y=0;y<canvas.height;y+=1){let count=0;for(let x=0;x<canvas.width;x+=1){const offset=(y*canvas.width+x)*4;if(pixels[offset+3]>12&&(pixels[offset]<246||pixels[offset+1]<246||pixels[offset+2]<246))count+=1}ink.push(count)}
  const boundaries=[0]
  const average=canvas.height/rowCount
  for(let index=1;index<rowCount;index+=1){const expected=average*index;const radius=Math.max(2,Math.floor(average*.32));let best=Math.round(expected);let bestScore=Infinity;for(let y=Math.max(1,Math.floor(expected-radius));y<=Math.min(canvas.height-1,Math.ceil(expected+radius));y+=1){const score=ink[y]+Math.abs(y-expected)/average;if(score<bestScore){best=y;bestScore=score}}boundaries.push(best)}
  boundaries.push(canvas.height)
  let bounds:(number[]|null)[]=Array.from({length:rowCount},(_,index)=>[boundaries[index],boundaries[index+1]])
  if(brandId==='brand-29') bounds=[[0,38],[38,72],[72,110],[110,153],[220,260],[260,310],null,[325,372],[375,425],[425,475],[520,560],[560,602],null,null,[700,742],[742,792],[815,858],null,[900,936],[940,1018],[1020,1060],[1060,1107],[1107,1157]]
  return bounds.map(item=>{
    if(!item)return null
    const [top,bottom]=item;let minX=canvas.width,maxX=-1,minY=bottom,maxY=-1
    for(let y=top;y<bottom;y+=1)for(let x=0;x<canvas.width;x+=1){const offset=(y*canvas.width+x)*4;const isInk=pixels[offset+3]>12&&(pixels[offset]<246||pixels[offset+1]<246||pixels[offset+2]<246);if(isInk){minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y)}}
    if(maxX<minX||maxY<minY)return null
    minX=Math.max(0,minX-2);maxX=Math.min(canvas.width-1,maxX+2);minY=Math.max(top,minY-2);maxY=Math.min(bottom-1,maxY+2)
    const crop=document.createElement('canvas');crop.width=maxX-minX+1;crop.height=maxY-minY+1
    crop.getContext('2d')?.drawImage(source,minX,minY,crop.width,crop.height,0,0,crop.width,crop.height)
    return crop.toDataURL('image/webp',.92)
  })
}

function CatalogBrand({item,rows,visible,quantities,setQuantities,rowRefs}:{
  item:CabinetCatalogBrand;rows:CatalogRow[];visible:Set<string>;quantities:Record<string,number>
  setQuantities:React.Dispatch<React.SetStateAction<Record<string,number>>>
  rowRefs:React.MutableRefObject<Record<string,HTMLTableRowElement|null>>
}) {
  const grouped=GROUPED.has(item.id)
  const [slices,setSlices]=useState<(string|null)[]|null>(null)
  useEffect(()=>{
    let active=true
    if(!item.photo||grouped){setSlices(null);return}
    void sliceProductPhoto(item.photo,rows.length,item.id).then(result=>{if(active)setSlices(result)})
    return()=>{active=false}
  },[grouped,item.id,item.photo,rows.length])
  const shown=rows.some(row=>visible.has(row.id))
  return <section className="brand" aria-labelledby={item.id} hidden={!shown}>
    <div className="brand-heading"><p className="category">{item.category}</p><div className="brand-title"><h2 id={item.id}>{item.name}</h2>{item.logo&&<Image image={item.logo} className="brand-logo"/>}</div></div>
    <div className={`brand-body${grouped?' is-grouped':slices?' is-sliced':''}`}>
      {!grouped&&item.photo&&<Image image={item.photo} className="product-photo"/>}
      <table><colgroup>{item.photo&&<col className="product-image-col"/>}{item.columns.map((className,index)=><col className={className} key={index}/>)}<col className="order-quantity-col"/></colgroup>
        <thead><tr>{item.photo&&<th scope="col" className="sr-only">Товар</th>}{item.headers.map((cell,index)=><th scope="col" className={cell.className} key={index}><CellText cell={cell}/></th>)}<th scope="col">Количество</th></tr></thead>
        <tbody>{rows.map((row,index)=><tr key={row.id} hidden={!visible.has(row.id)} ref={element=>{rowRefs.current[row.id]=element}}>
          {item.photo&&(grouped ? index===0&&<td className="grouped-product-cell" rowSpan={rows.length}><Image image={item.photo} className="grouped-product-photo"/></td> : <td className="product-image-cell">{slices?.[index]&&<img className="row-product-photo" src={slices[index]??undefined} alt={row.cells[0]?.text??''}/>}</td>)}
          {row.cells.map((cell,cellIndex)=>cell.tag==='th' ? <th scope="row" title={cell.text} className={cell.className} key={cellIndex}><CellText cell={cell}/></th> : <td className={cell.className} key={cellIndex}><CellText cell={cell}/></td>)}
          <td><input className="order-quantity" type="number" min="0" step="1" inputMode="numeric" placeholder="0" aria-label={`Количество: ${row.cells[0]?.text ?? ''}`} value={quantities[row.id]||''} onChange={event=>setQuantities(current=>({...current,[row.id]:Math.max(0,Number.parseInt(event.target.value,10)||0)}))}/></td>
        </tr>)}</tbody>
      </table>
    </div>
  </section>
}

export function CabinetCatalog({repeatRows,onRepeatApplied,onOrderCreated}:{
  repeatRows?: {rowId:string;quantity:number}[]
  onRepeatApplied?: () => void
  onOrderCreated?: (number:string) => void
}) {
  const [addresses,setAddresses] = useState<{id:string;label:string;city:string;line:string}[]>([])
  const [addressId,setAddressId] = useState('')
  const [addingAddress,setAddingAddress] = useState(false)
  const [savingAddress,setSavingAddress] = useState(false)
  const [query,setQuery] = useState('')
  const [brand,setBrand] = useState('')
  const [quantities,setQuantities] = useState<Record<string,number>>({})
  const [sending,setSending] = useState(false)
  const [sent,setSent] = useState(false)
  const [note,setNote] = useState('')
  const [invoiceDate,setInvoiceDate] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const rowRefs = useRef<Record<string,HTMLTableRowElement|null>>({})
  const requestKey = useRef(crypto.randomUUID())

  const rows = useMemo(() => {
    let rowIndex = 0
    return data.brands.flatMap(item => item.rows.map(cells => {
      const catalogItem=data.items[rowIndex++]
      return {brand:item,id:catalogItem.id,legacyId:catalogItem.legacyId,cells}
    }))
  },[])
  const selected = useMemo<CabinetCatalogSelection[]>(() => rows.flatMap(row => {
    const quantity = quantities[row.id] ?? 0
    if (quantity<=0) return []
    const priceCell = row.cells.find(cell=>cell.className.split(' ').includes('price') && !cell.className.split(' ').includes('box-price'))
    const unitPrice = Number.parseInt(priceCell?.text.replace(/[^0-9]/g,'') ?? '0',10) || 0
    return [{rowId:row.id,title:row.cells[0]?.text ?? '',quantity,unitPrice}]
  }),[quantities,rows])
  const totalQty = selected.reduce((sum,line)=>sum+line.quantity,0)
  const total = selected.reduce((sum,line)=>sum+line.quantity*line.unitPrice,0)
  const words = normalize(query).trim().split(/\s+/).filter(Boolean)
  const visible = useMemo(() => new Set(rows.filter(row => {
    if (brand && row.brand.name!==brand) return false
    const searchable = normalize(`${row.brand.name} ${row.brand.category} ${row.cells[0]?.text ?? ''}`)
    return words.every(word=>searchable.includes(word))
  }).map(row=>row.id)),[brand,rows,words.join('|')])

  useEffect(()=>{
    if (!repeatRows?.length) return
    const restored:Record<string,number> = {}
    for (const repeated of repeatRows) {
      const row=rows.find(item=>item.id===repeated.rowId||item.legacyId===repeated.rowId)
      if(row)restored[row.id]=Math.max(0,Number(repeated.quantity)||0)
    }
    setQuantities(restored)
    const first=rows.find(item=>item.id===repeatRows[0].rowId||item.legacyId===repeatRows[0].rowId)
    requestAnimationFrame(()=>first&&rowRefs.current[first.id]?.scrollIntoView({behavior:'smooth',block:'center'}))
    onRepeatApplied?.()
  },[repeatRows,onRepeatApplied,rows])

  function openInvoice() {void djangoApi<{results:{id:string;label:string;city:string;line:string}[]}>('/api/v1/auth/addresses/?page_size=100').then(data=>{setAddresses(data.results);if(data.results.length===1)setAddressId(data.results[0].id)}).catch(()=>setNote('Не удалось загрузить адреса')); setNote('');setSent(false);setInvoiceDate(new Date().toLocaleString('ru-RU',{dateStyle:'long',timeStyle:'short'}));dialog.current?.showModal()}
  async function sendInvoice() {
    if (!selected.length || sending || !addressId || addingAddress) return
    setSending(true);setNote('')
    try {
      await djangoApi('/api/v1/auth/csrf/')
      const order = await djangoJson<ApiOrder>('/api/v1/catalog-invoice/','POST',{
        delivery_address_id:addressId,
        lines:selected.map(line=>({row_id:line.rowId,quantity:String(line.quantity)})),
      },{'Idempotency-Key':requestKey.current})
      setSent(true);setNote(`Заказ ${order.number} принят. Переходим в историю заказов…`);setQuantities({})
      window.setTimeout(()=>onOrderCreated?.(order.number),1400)
    } catch(error) {
      setNote(error instanceof Error ? error.message : 'Не удалось отправить накладную')
      requestKey.current=crypto.randomUUID()
    } finally {setSending(false)}
  }

  return <div className="cabinet-catalog">
    <header className="sheet masthead"><div><h1>{data.title}</h1><p className="date">{data.date}</p></div><Image image={data.wordmark} className="wordmark"/></header>
    <main className="sheet">
      <div className="filters" role="search" aria-label="Поиск по каталогу">
        <label className="sr-only" htmlFor="cabinet-catalog-query">Поиск товара</label>
        <input id="cabinet-catalog-query" type="search" placeholder="Поиск товара" autoComplete="off" value={query} onChange={event=>setQuery(event.target.value)}/>
        <label className="sr-only" htmlFor="cabinet-catalog-brand">Бренд или раздел</label>
        <select id="cabinet-catalog-brand" value={brand} onChange={event=>setBrand(event.target.value)}><option value="">Все бренды и разделы</option>{data.brands.map(item=><option key={item.id}>{item.name}</option>)}</select>
      </div>
      <p className="sr-only" role="status">{visible.size ? `Найдено позиций: ${visible.size}` : 'По вашему запросу ничего не найдено.'}</p>
      <p className="empty" hidden={visible.size>0}>По вашему запросу ничего не найдено.</p>
      <div className="catalog-actions"><span className="selection-summary"><strong>{selected.length ? `${selected.length} позиций · ${totalQty} шт.` : 'Ничего не выбрано'}</strong><br/>Укажите количество в строках каталога</span><button className="document-button" type="button" disabled={!selected.length} onClick={openInvoice}>Сформировать накладную</button></div>
      {data.brands.map(item=><CatalogBrand key={item.id} item={item} rows={rows.filter(row=>row.brand.id===item.id)} visible={visible} quantities={quantities} setQuantities={setQuantities} rowRefs={rowRefs}/>)}
    </main>
    <footer className="sheet contacts"><p>г. Астана, ул. Керей Жанибек хандар 50</p><p><a href="tel:+77005220006">+7 700 522 00 06</a><br/><a href="http://nstore.kz/">nstore.kz</a></p></footer>
    <dialog ref={dialog} className="invoice-dialog">
      <div className="invoice-toolbar"><strong>Предварительная накладная</strong><button className={`invoice-button${sent?' is-success':''}`} type="button" disabled={sending||sent||!addressId||addingAddress} onClick={()=>void sendInvoice()}>{sent?'✓ Отправлено':sending?'Отправляем…':'Отправить'}</button><button className="invoice-close" type="button" aria-label="Закрыть" onClick={()=>dialog.current?.close()}>×</button></div>
      <p className="invoice-note" role="status">{note}</p>
      {!sent && <div style={{padding:16}}>
        <label>Адрес доставки<select aria-label="Адрес доставки" value={addressId} onChange={e=>setAddressId(e.target.value)} style={{display:'block',width:'100%',padding:10,margin:'8px 0'}}><option value="">Выберите адрес</option>{addresses.map(a=><option key={a.id} value={a.id}>{a.label} — {[a.city,a.line].filter(Boolean).join(', ')}</option>)}</select></label>
        {!addingAddress ? <button className="checkout-address-button secondary" type="button" onClick={()=>setAddingAddress(true)}>+ Добавить адрес доставки</button> : <form className="checkout-address-form" aria-label="Новый адрес доставки" style={{display:'grid',gap:10,marginTop:12}} onSubmit={async event=>{
          event.preventDefault();setSavingAddress(true);setNote('')
          try {const address=await djangoJson<{id:string;label:string;city:string;line:string}>('/api/v1/auth/addresses/','POST',Object.fromEntries(new FormData(event.currentTarget)));setAddresses(old=>[...old,address]);setAddressId(address.id);setAddingAddress(false)}catch(error){setNote((error as Error).message)}finally{setSavingAddress(false)}
        }}><label>Название<input name="label" required maxLength={100}/></label><label>Город<input name="city" required maxLength={100}/></label><label>Улица, дом, квартира / офис<input name="line" required maxLength={350}/></label><div className="checkout-address-actions"><button className="checkout-address-button primary" type="submit" disabled={savingAddress}>{savingAddress?'Сохраняем…':'Сохранить и выбрать'}</button><button className="checkout-address-button secondary" type="button" disabled={savingAddress} onClick={()=>setAddingAddress(false)}>Отмена</button></div></form>}
      </div>}
      <div className="invoice-document"><div className="invoice-head"><div><h2>Расходная накладная</h2><p>NSTORE · предварительный документ</p></div><div className="invoice-meta"><strong>Без номера</strong><br/><span>{invoiceDate}</span><br/>Покупатель: клиент NSTORE</div></div>
        <div className="invoice-table-wrap"><table className="invoice-table"><thead><tr><th>№</th><th>Номенклатура</th><th>Количество</th><th>Ед.</th><th>Цена</th><th>Сумма</th></tr></thead><tbody>{selected.map((line,index)=><tr key={line.rowId}><td>{index+1}</td><td>{line.title}</td><td>{line.quantity}</td><td>шт.</td><td>{money.format(line.unitPrice)}</td><td><strong>{money.format(line.quantity*line.unitPrice)}</strong></td></tr>)}</tbody></table></div>
        <div className="invoice-total"><span>Итого:</span><strong>{money.format(total)} ₸</strong></div>
      </div>
    </dialog>
  </div>
}
