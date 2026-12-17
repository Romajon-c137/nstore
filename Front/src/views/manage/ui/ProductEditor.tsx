'use client'

import { useEffect,useRef,useState,type FormEvent } from 'react'
import { djangoJson,DjangoApiError } from '@/shared/lib/djangoApi'
import type { Overview,Product } from '../model'
import { money } from '../model'
import styles from './manage.module.css'

type Errors=Record<string,string>
function apiErrors(error:unknown):Errors {
  if(!(error instanceof DjangoApiError)||!error.payload||typeof error.payload!=='object')return {_form:(error as Error).message}
  const details=(error.payload as {error?:{details?:unknown}}).error?.details
  if(!details||typeof details!=='object')return {_form:error.message}
  return Object.fromEntries(Object.entries(details).map(([key,value])=>[key,Array.isArray(value)?String(value[0]):String(value)]))
}

export default function ProductEditor({product,categories,onClose,onSaved}:{product:Product;categories:Overview['categories'];onClose:()=>void;onSaved:(product:Product)=>void}) {
  const [errors,setErrors]=useState<Errors>({})
  const [saving,setSaving]=useState(false)
  const [dirty,setDirty]=useState(false)
  const dialog=useRef<HTMLDialogElement>(null)
  const [variants,setVariants]=useState(product.variants.map(v=>({...v,retail_price_override:v.retail_price_override??''})))
  useEffect(()=>{const previous=document.activeElement as HTMLElement|null;dialog.current?.showModal();return()=>{dialog.current?.close();previous?.focus()}},[])
  useEffect(()=>{const warn=(event:BeforeUnloadEvent)=>{if(dirty)event.preventDefault()};addEventListener('beforeunload',warn);return()=>removeEventListener('beforeunload',warn)},[dirty])
  function requestClose(){if(saving)return;if(!dirty||window.confirm('Закрыть редактор? Несохранённые изменения будут потеряны.'))onClose()}
  function change(id:string,field:string,value:string){setDirty(true);setVariants(rows=>rows.map(v=>v.id===id?{...v,[field]:value}:v));setErrors({})}
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();setErrors({});setSaving(true)
    const form=new FormData(event.currentTarget)
    try {
      const updated=await djangoJson<Product>(`/api/v1/manage/products/${product.id}/`,'PATCH',{
        promotion_price:form.get('promotion_price')||null,title:form.get('title'),brand:form.get('brand'),description:form.get('description'),category:form.get('category')||null,status:form.get('status'),seo_title:form.get('seo_title'),seo_description:form.get('seo_description'),
        variants:variants.map(v=>({id:v.id,display_name:v.display_name,unit:v.unit,package_label:v.package_label,package_qty:v.package_qty,min_qty:v.min_qty,qty_step:v.qty_step,retail_price_override:v.retail_price_override===''?null:v.retail_price_override,image_url:v.image_url})),
      });setDirty(false);onSaved(updated)
    } catch(e){setErrors(apiErrors(e))} finally{setSaving(false)}
  }
  return <dialog ref={dialog} className={styles.drawer} aria-labelledby="editor-title" onCancel={e=>{e.preventDefault();requestClose()}}>
    <form onSubmit={submit} onInput={()=>setDirty(true)}>
      <header className={styles.editorHead}><div><h2 id="editor-title">{product.title}</h2><p>Артикул: {variants[0]?.sku||'не указан'}</p></div><button type="button" className={styles.close} onClick={requestClose} disabled={saving} aria-label="Закрыть редактор">×</button></header>
      <div className={styles.editorBody}>
        {errors._form&&<div role="alert" className={styles.error}>{errors._form}</div>}
        <section className={styles.formSection}><h3>Основное</h3><label className={styles.field}>Название товара<input name="title" defaultValue={product.title} required maxLength={500}/>{errors.title&&<small className={styles.fieldError}>{errors.title}</small>}</label><div className={styles.twoCols}><label className={styles.field}>Категория<select name="category" defaultValue={product.category??''}><option value="">Без категории</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label className={styles.field}>Бренд<input name="brand" defaultValue={product.brand} maxLength={255}/></label></div><label className={styles.field}>Описание<textarea name="description" defaultValue={product.description} rows={4}/></label></section>
        <section className={styles.formSection}><h3>Цена и акция</h3>{variants.map((v,index)=><div key={v.id} className={styles.variantBlock}><strong>{variants.length>1?`Вариант ${index+1} · `:''}{v.sku||'Без артикула'}</strong><div className={styles.twoCols}><label className={styles.field}>Обычная цена, ₸<input type="number" min="0" step="0.0001" value={v.retail_price_override} placeholder={v.source_price??'Из 1С'} onChange={e=>change(v.id,'retail_price_override',e.target.value)}/><small>Из 1С: {money(v.source_price)}</small></label>{index===0&&<label className={styles.field}>Цена по акции, ₸<input name="promotion_price" type="number" min="0.01" step="0.01" defaultValue={product.promotion_price??''} placeholder="Без акции"/>{errors.promotion_price&&<small className={styles.fieldError}>{errors.promotion_price}</small>}</label>}</div><label className={styles.field}>Название варианта<input value={v.display_name} placeholder="Название товара" maxLength={500} onChange={e=>change(v.id,'display_name',e.target.value)}/></label><div className={styles.threeCols}><label className={styles.field}>Ед. продажи<input value={v.unit} required onChange={e=>change(v.id,'unit',e.target.value)}/></label><label className={styles.field}>Минимум<input type="number" min="0.000001" step="0.000001" value={v.min_qty} required onChange={e=>change(v.id,'min_qty',e.target.value)}/></label><label className={styles.field}>Шаг<input type="number" min="0.000001" step="0.000001" value={v.qty_step} required onChange={e=>change(v.id,'qty_step',e.target.value)}/></label></div></div>)}</section>
        <section className={styles.formSection}><h3>Видимость</h3><label className={styles.field}>Статус<select name="status" defaultValue={product.status}><option value="published">Опубликован</option><option value="draft">Черновик</option><option value="archived">Скрыт</option></select>{errors.status&&<small className={styles.fieldError}>{errors.status}</small>}</label></section>
        <section className={styles.formSection}><h3>Фото</h3>{variants.map(v=><label key={v.id} className={styles.field}>Ссылка на фото · {v.sku||'без артикула'}<input type="url" value={v.image_url} placeholder="https://…" onChange={e=>change(v.id,'image_url',e.target.value)}/><small>HTTPS-ссылка. Пустое поле использует фото из 1С.</small></label>)}</section>
        <details className={styles.seo}><summary>SEO-настройки</summary><label className={styles.field}>SEO-заголовок<input name="seo_title" defaultValue={product.seo_title} maxLength={255}/></label><label className={styles.field}>SEO-описание<textarea name="seo_description" defaultValue={product.seo_description} rows={3}/></label></details>
      </div>
      <footer className={styles.editorFoot}><button type="button" className={styles.secondary} onClick={requestClose} disabled={saving}>Отмена</button><button className={styles.primary} disabled={saving}>{saving?'Сохраняем…':'Сохранить'}</button></footer>
    </form>
  </dialog>
}
