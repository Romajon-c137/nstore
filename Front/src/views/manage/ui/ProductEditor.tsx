'use client'

import { useEffect,useRef,useState,type FormEvent } from 'react'
import { djangoJson } from '@/shared/lib/djangoApi'
import type { Overview,Product } from '../model'
import { money } from '../model'
import styles from './manage.module.css'

export default function ProductEditor({product,categories,onClose,onSaved}:{product:Product;categories:Overview['categories'];onClose:()=>void;onSaved:()=>void}) {
  const [error,setError] = useState('')
  const [saving,setSaving] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const [variants,setVariants] = useState(product.variants.map(v=>({...v,retail_price_override:v.retail_price_override??''})))
  useEffect(()=>{const element=dialog.current;const previous=document.activeElement as HTMLElement|null;element?.showModal();return()=>{element?.close();previous?.focus()}},[])
  function change(id:string,field:string,value:string) {setVariants(rows=>rows.map(v=>v.id===id?{...v,[field]:value}:v))}
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();setError('');setSaving(true)
    const form=new FormData(event.currentTarget)
    try {
      await djangoJson(`/api/v1/manage/products/${product.id}/`,'PATCH',{
        title:form.get('title'),brand:form.get('brand'),description:form.get('description'),
        category:form.get('category')||null,seo_title:form.get('seo_title'),seo_description:form.get('seo_description'),
        variants:variants.map(v=>({id:v.id,display_name:v.display_name,unit:v.unit,package_label:v.package_label,
          package_qty:v.package_qty,min_qty:v.min_qty,qty_step:v.qty_step,
          retail_price_override:v.retail_price_override===''?null:v.retail_price_override,image_url:v.image_url})),
      })
      onSaved()
    } catch(e){setError((e as Error).message)} finally{setSaving(false)}
  }
  return <dialog ref={dialog} className={styles.dialog} aria-labelledby="editor-title" onCancel={e=>{if(saving)e.preventDefault();else onClose()}}>
    <form onSubmit={submit}>
      <header className={styles.editorHead}><div><span className={styles.eyebrow}>КАРТОЧКА ТОВАРА</span><h2 id="editor-title">Редактирование</h2></div><button type="button" className={styles.close} onClick={onClose} disabled={saving} aria-label="Закрыть редактор">×</button></header>
      <div className={styles.editorBody}>
        <div className={styles.notice}>Ваши ручные настройки сохранятся при следующем обновлении из 1С.</div>
        <label className={styles.field}>Название товара<input name="title" defaultValue={product.title} required maxLength={500}/></label>
        <div className={styles.twoCols}>
          <label className={styles.field}>Категория<select name="category" defaultValue={product.category??''}><option value="">Без категории</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label className={styles.field}>Бренд<input name="brand" defaultValue={product.brand} maxLength={255}/></label>
        </div>
        <label className={styles.field}>Описание<textarea name="description" defaultValue={product.description} rows={4}/></label>
        {variants.map((v,index)=><fieldset key={v.id} className={styles.variant}>
          <legend>Вариант {variants.length>1?index+1:''} · {v.sku||'Без артикула'}</legend>
          <p className={styles.sourceName}>В 1С: {v.source_name}</p>
          <label className={styles.field}>Название варианта на сайте<input value={v.display_name} placeholder="Использовать название товара / 1С" maxLength={500} onChange={e=>change(v.id,'display_name',e.target.value)}/></label>
          <div className={styles.twoCols}>
            <label className={styles.field}>Розничная цена вручную, ₸<input type="number" min="0" step="0.0001" value={v.retail_price_override} placeholder={v.source_price??'Из 1С'} onChange={e=>change(v.id,'retail_price_override',e.target.value)}/><small>Пустое поле — цена из 1С: {money(v.source_price)}. Корпоративные прайсы не меняются.</small></label>
            <div className={styles.sourceStock}><span>Остаток из 1С</span><strong>{v.stock==null?'Неизвестен':Number(v.stock)} <small>{v.unit}</small></strong><small>{v.is_active?'Позиция активна в источнике':'Позиция отсутствует или скрыта в 1С'}</small></div>
          </div>
          <div className={styles.threeCols}>
            <label className={styles.field}>Ед. продажи<input value={v.unit} required maxLength={32} onChange={e=>change(v.id,'unit',e.target.value)}/></label>
            <label className={styles.field}>Минимум<input type="number" min="0.000001" step="0.000001" value={v.min_qty} required onChange={e=>change(v.id,'min_qty',e.target.value)}/></label>
            <label className={styles.field}>Шаг количества<input type="number" min="0.000001" step="0.000001" value={v.qty_step} required onChange={e=>change(v.id,'qty_step',e.target.value)}/></label>
          </div>
          <div className={styles.twoCols}>
            <label className={styles.field}>Упаковка<input value={v.package_label} maxLength={255} placeholder="Например, коробка" onChange={e=>change(v.id,'package_label',e.target.value)}/></label>
            <label className={styles.field}>Количество в упаковке<input type="number" min="0.000001" step="0.000001" value={v.package_qty} required onChange={e=>change(v.id,'package_qty',e.target.value)}/></label>
          </div>
          <label className={styles.field}>Ссылка на фотографию<input type="url" value={v.image_url} placeholder="https://…" onChange={e=>change(v.id,'image_url',e.target.value)}/><small>Можно задать своё фото по HTTPS-ссылке. Пустое поле возвращает фотографии из импорта.</small></label>
        </fieldset>)}
        <details className={styles.seo}><summary>Название и описание для поиска</summary><label className={styles.field}>SEO-заголовок<input name="seo_title" defaultValue={product.seo_title} maxLength={255}/></label><label className={styles.field}>SEO-описание<textarea name="seo_description" defaultValue={product.seo_description} maxLength={500} rows={3}/></label></details>
        {error&&<div role="alert" className={styles.error}>{error}</div>}
      </div>
      <footer className={styles.editorFoot}><button type="button" className={styles.secondary} onClick={onClose} disabled={saving}>Отмена</button><button className={styles.primary} disabled={saving}>{saving?'Сохраняем…':'Сохранить изменения'}</button></footer>
    </form>
  </dialog>
}
