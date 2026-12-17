'use client'

import { useEffect,useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { djangoApi } from '@/shared/lib/djangoApi'
import type { Customer,CustomerDetail } from '../model'
import { date,money } from '../model'
import styles from './manage.module.css'

const statuses:Record<string,string>={new:'Новый',queued:'В очереди CRM',sent:'Передан в CRM',needs_attention:'Требует внимания',cancelled:'Отменён'}
const roles:Record<string,string>={owner:'Владелец',buyer:'Закупщик',viewer:'Просмотр'}

export default function CustomerDrawer({customer,onClose}:{customer:Customer;onClose:()=>void}){
  const ref=useRef<HTMLDialogElement>(null)
  const detail=useQuery({queryKey:['manage-customer',customer.id],queryFn:()=>djangoApi<CustomerDetail>(`/api/v1/manage/customers/${customer.id}/`,{cache:'no-store'}),retry:false})
  useEffect(()=>{ref.current?.showModal()},[])
  const data=detail.data
  return <dialog ref={ref} className={`${styles.drawer} ${styles.customerDrawer}`} onClose={onClose} onCancel={onClose}>
    <div className={styles.customerDrawerLayout}>
      <header className={styles.editorHead}><div><h2>{customer.full_name||customer.email}</h2><p>Клиент Cabinet · зарегистрирован {date(customer.date_joined)}</p></div><button className={styles.close} onClick={onClose} aria-label="Закрыть">×</button></header>
      <div className={styles.editorBody}>
        {detail.isLoading&&<div className={styles.empty}>Загружаем данные клиента…</div>}
        {detail.error&&<div className={styles.error}>{(detail.error as Error).message}</div>}
        {data&&<>
          <section className={styles.formSection}><h3>Контакты и учётная запись</h3><dl className={styles.detailsGrid}><div><dt>Email</dt><dd>{data.email}</dd></div><div><dt>Телефон</dt><dd>{data.phone||'Не указан'}</dd></div><div><dt>Имя</dt><dd>{data.full_name||'Не указано'}</dd></div><div><dt>Последний вход</dt><dd>{data.last_login?date(data.last_login):'Ещё не входил'}</dd></div><div><dt>Статус</dt><dd>{data.is_active?'Активен':'Отключён'}</dd></div><div><dt>Код 1С</dt><dd>{data.external_ref||'Не указан'}</dd></div></dl></section>
          <section className={styles.formSection}><h3>Компании ({data.companies.length})</h3>{data.companies.length?data.companies.map(company=><div className={styles.infoRow} key={company.id}><div><strong>{company.name}</strong><small>БИН {company.bin||'не указан'} · {roles[company.role]||company.role}</small></div><span>{company.can_order?'Может заказывать':'Без заказов'}</span></div>):<p className={styles.mutedText}>Компании не добавлены.</p>}</section>
          <section className={styles.formSection}><h3>Адреса ({data.addresses.length})</h3>{data.addresses.length?data.addresses.map(address=><div className={styles.infoRow} key={address.id}><div><strong>{address.label}{address.is_default?' · Основной':''}</strong><small>{[address.city,address.line].filter(Boolean).join(', ')}{address.company_name?` · ${address.company_name}`:''}</small>{address.comment&&<small>Комментарий: {address.comment}</small>}</div></div>):<p className={styles.mutedText}>Адреса не добавлены.</p>}</section>
          <section className={styles.formSection}><h3>Заказы ({data.orders.length})</h3>{data.orders.length?data.orders.map(order=><details className={styles.orderCard} key={order.id}><summary><span><strong>№ {order.number}</strong><small>{date(order.created_at)} · {statuses[order.status]||order.status}</small></span><b>{money(order.total)}</b></summary><div className={styles.orderBody}><dl className={styles.detailsGrid}><div><dt>Контакт</dt><dd>{order.contact_name}</dd></div><div><dt>Телефон</dt><dd>{order.contact_phone}</dd></div><div><dt>Email</dt><dd>{order.contact_email||'—'}</dd></div><div><dt>Доставка</dt><dd>{order.delivery_method==='pickup'?'Самовывоз':'Доставка'}</dd></div><div className={styles.wideDetail}><dt>Адрес</dt><dd>{order.delivery_address||'—'}</dd></div><div><dt>Компания</dt><dd>{order.company_name||'Частный заказ'}</dd></div><div><dt>CRM ID</dt><dd>{order.crm_external_id||'—'}</dd></div>{order.comment&&<div className={styles.wideDetail}><dt>Комментарий</dt><dd>{order.comment}</dd></div>}</dl><div className={styles.orderLines}>{order.lines.map(line=><div key={line.id}><span><strong>{line.title}</strong><small>Арт. {line.sku||'—'} · {Number(line.quantity)} {line.unit} × {money(line.unit_price)}</small></span><b>{money(line.line_total)}</b></div>)}</div>{order.invoice_url&&<a className={styles.invoiceLink} href={order.invoice_url} target="_blank" rel="noreferrer">Открыть счёт</a>}</div></details>):<p className={styles.mutedText}>Заказов пока нет.</p>}</section>
        </>}
      </div>
    </div>
  </dialog>
}
