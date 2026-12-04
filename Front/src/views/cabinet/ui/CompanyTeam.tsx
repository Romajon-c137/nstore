'use client'
import { useState,type FormEvent } from 'react'
import { useQuery,useQueryClient } from '@tanstack/react-query'
import styles from './cabinet.module.css'
import { djangoApi,djangoJson } from '@/shared/lib/djangoApi'
type Member = {id:string;name:string;email:string;role:string;can_order:boolean}
export default function CompanyTeam({companyId}:{companyId:string}) {
  const path = `/api/v1/auth/companies/${companyId}/team/`
  const queryKey = ['company-team',companyId]
  const client = useQueryClient()
  const [message,setMessage] = useState('')
  const [busy,setBusy] = useState(false)
  const members = useQuery({queryKey,queryFn:() => djangoApi<Member[]>(path)})
  async function invite(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();setBusy(true);setMessage('')
    const form=event.currentTarget
    try {await djangoJson(path,'POST',{email:new FormData(form).get('email')});setMessage('Приглашение отправлено');form.reset()}
    catch(error) {setMessage((error as Error).message)} finally {setBusy(false)}
  }
  async function update(member:Member,remove=false) {
    setMessage('')
    try {await djangoJson(path,remove ? 'DELETE' : 'PATCH',{member_id:member.id,can_order:!member.can_order});await client.invalidateQueries({queryKey})}
    catch(error) {setMessage((error as Error).message)}
  }
  return <div className={styles.team}><h3>Сотрудники</h3>{members.error && <p className={styles.error} role="alert">{members.error.message}</p>}{members.data?.map(member => <div key={member.id} className={styles.member}><div><strong>{member.name || member.email}</strong><small>{member.role === 'owner' ? 'Владелец' : member.can_order ? 'Может заказывать' : 'Просмотр'}</small></div>{member.role !== 'owner' && <div className={styles.rowActions}><button className={styles.textButton} onClick={() => void update(member)}>Изменить право заказа</button><button className={styles.deleteButton} onClick={() => void update(member,true)}>Удалить</button></div>}</div>)}<form onSubmit={invite} className={styles.inviteForm}><label>Пригласить сотрудника<input required type="email" name="email" placeholder="name@example.com" /></label><button className="sh-btn primary" disabled={busy}>{busy ? 'Отправка…' : 'Отправить приглашение'}</button></form>{message && <p className={styles.notice} role="status">{message}</p>}</div>
}
