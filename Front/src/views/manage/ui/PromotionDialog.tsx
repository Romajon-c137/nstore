'use client'

import { useEffect,useRef,useState,type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { djangoApi,djangoJson,DjangoApiError } from '@/shared/lib/djangoApi'
import type { Product } from '../model'
import { money } from '../model'
import styles from './manage.module.css'

function regularPrice(product:Product) {
  const variant=product.variants[0]
  return variant?.retail_price_override??variant?.source_price??variant?.price??null
}

function fieldMessage(error:unknown) {
  if(!(error instanceof DjangoApiError)||!error.payload||typeof error.payload!=='object')return (error as Error).message
  const details=(error.payload as {error?:{details?:unknown}}).error?.details
  if(details&&typeof details==='object') {
    const value=(details as Record<string,unknown>).promotion_price
    if(Array.isArray(value)&&typeof value[0]==='string')return value[0]
    if(typeof value==='string')return value
  }
  return error.message
}

export default function PromotionDialog({initialProduct,onClose,onSaved}:{initialProduct:Product|null;onClose:()=>void;onSaved:(product:Product)=>void}) {
  const dialog=useRef<HTMLDialogElement>(null)
  const [search,setSearch]=useState('')
  const [query,setQuery]=useState('')
  const [selected,setSelected]=useState<Product|null>(initialProduct)
  const [price,setPrice]=useState(initialProduct?.promotion_price??'')
  const [error,setError]=useState('')
  const [saving,setSaving]=useState(false)
  useEffect(()=>{dialog.current?.showModal();return()=>dialog.current?.close()},[])
  useEffect(()=>{const timer=setTimeout(()=>setQuery(search.trim()),250);return()=>clearTimeout(timer)},[search])
  const products=useQuery({queryKey:['promotion-picker',query],queryFn:()=>djangoApi<{results:Product[]}>(`/api/v1/manage/products/?page_size=8&search=${encodeURIComponent(query)}`,{cache:'no-store'}),enabled:!selected,retry:false})
  const regular=selected?regularPrice(selected):null
  const invalid=!!selected&&(!price||Number(price)<=0||regular!=null&&Number(price)>=Number(regular))
  async function submit(event:FormEvent) {
    event.preventDefault();if(!selected||invalid)return
    setSaving(true);setError('')
    try{const updated=await djangoJson<Product>(`/api/v1/manage/products/${selected.id}/`,'PATCH',{promotion_price:price});onSaved(updated)}
    catch(e){setError(fieldMessage(e))}finally{setSaving(false)}
  }
  return <dialog ref={dialog} className={styles.promoDialog} aria-labelledby="promotion-title" onCancel={e=>{e.preventDefault();if(!saving)onClose()}}>
    <form onSubmit={submit}>
      <header className={styles.modalHead}><div><h2 id="promotion-title">{selected?.promotion_slot?'Изменить цену по акции':'Добавить товар в акцию'}</h2><p>До 5 товаров одновременно</p></div><button type="button" className={styles.close} onClick={onClose} disabled={saving} aria-label="Закрыть">×</button></header>
      <div className={styles.modalBody}>
        {!selected?<><label className={styles.field}>Найти товар<input autoFocus value={search} onChange={e=>setSearch(e.target.value)} placeholder="Название или артикул"/></label><div className={styles.pickerList}>
          {products.isLoading&&<p className={styles.muted}>Ищем товары…</p>}
          {products.data?.results.map(product=><button type="button" key={product.id} onClick={()=>{setSelected(product);setPrice(product.promotion_price??'');setError('')}}><span><strong>{product.title}</strong><small>{product.variants[0]?.sku||'Без артикула'}</small></span><span>{money(regularPrice(product))}</span></button>)}
          {!products.isLoading&&products.data?.results.length===0&&<p className={styles.muted}>Товары не найдены</p>}
        </div></>:<>
          <div className={styles.selectedProduct}><div><span>Товар</span><strong>{selected.title}</strong><small>Артикул: {selected.variants[0]?.sku||'не указан'}</small></div>{!initialProduct&&<button type="button" onClick={()=>{setSelected(null);setPrice('');setError('')}}>Изменить</button>}</div>
          <div className={styles.regularPrice}><span>Текущая цена</span><strong>{money(regular)}</strong></div>
          <label className={styles.field}>Цена по акции, ₸<input autoFocus type="number" min="0.01" step="0.01" value={price} onChange={e=>{setPrice(e.target.value);setError('')}} aria-invalid={!!error||invalid}/>{invalid&&price&&<small className={styles.fieldError}>Цена должна быть больше нуля и ниже текущей.</small>}{error&&<small className={styles.fieldError}>{error}</small>}</label>
        </>}
      </div>
      <footer className={styles.modalFoot}><button type="button" className={styles.secondary} onClick={onClose} disabled={saving}>Отмена</button><button className={styles.primary} disabled={!selected||invalid||saving}>{saving?'Сохраняем…':'Сохранить'}</button></footer>
    </form>
  </dialog>
}
