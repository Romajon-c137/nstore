'use client'

import { LangSwitch } from '@/features/language-switch'
import { useLanguage } from '@/shared/i18n/LanguageContext'
import { useNavigate } from '@/shared/lib/navigation'
import { djangoJson } from '@/shared/lib/djangoApi'
import { useEffect,useRef,useState } from 'react'
import { Link } from '@/shared/lib/navigation'
import styles from './auth.module.css'

type Tab = 'choice' | 'login' | 'forgot' | 'sent' | 'newpass'
type MsgType = 'error' | 'success' | ''

// ─── Icons ────────────────────────────────────────────────────────────────────

function IconEmail() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
    </svg>
  )
}
function IconLock() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  )
}
function IconGoogle() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M21.6 12.23c0-.71-.06-1.4-.18-2.07H12v3.92h5.38a4.6 4.6 0 0 1-2 3.02v2.54h3.24c1.9-1.75 2.98-4.33 2.98-7.41Z" />
      <path fill="#34A853" d="M12 22c2.7 0 4.98-.9 6.63-2.36l-3.25-2.54c-.9.6-2.05.96-3.38.96-2.6 0-4.81-1.76-5.6-4.13H3.05v2.62A10 10 0 0 0 12 22Z" />
      <path fill="#FBBC05" d="M6.4 13.93A6 6 0 0 1 6.08 12c0-.67.12-1.32.32-1.93V7.45H3.05A10 10 0 0 0 2 12c0 1.64.39 3.19 1.05 4.55l3.35-2.62Z" />
      <path fill="#EA4335" d="M12 5.94c1.47 0 2.79.5 3.83 1.5l2.87-2.88A9.62 9.62 0 0 0 12 2a10 10 0 0 0-8.95 5.45l3.35 2.62C7.19 7.7 9.4 5.94 12 5.94Z" />
    </svg>
  )
}

// ─── UI Primitives ────────────────────────────────────────────────────────────

function InputField({ id, type, placeholder, icon, onEnter }: {
  id: string; type: string; placeholder: string; icon: React.ReactNode; onEnter?: () => void
}) {
  const [visible,setVisible] = useState(false)
  const { tr } = useLanguage()
  const password = type === 'password'
  const autocomplete: Record<string,string> = {
    'l-email': 'username', 'r-email': 'email', 'f-email': 'email',
    'l-pass': 'current-password', 'r-pass': 'new-password', 'np-1': 'new-password', 'np-2': 'new-password',
    'r-name': 'name', 'r-phone': 'tel', 'r-company': 'organization',
  }
  return <div className={styles.field}>
    <label htmlFor={id}>{placeholder}</label>
    <div className={styles.inputWrap}>
      <span className={styles.inputIcon} aria-hidden="true">{icon}</span>
      <input id={id} type={password && visible ? 'text' : type} name={id}
        autoComplete={autocomplete[id] ?? 'off'} placeholder={type === 'email' ? 'name@example.com' : placeholder}
        className={password ? styles.password : undefined}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); onEnter?.() } }} />
      {password && <button type="button" className={styles.reveal} onClick={() => setVisible(value => !value)}
        aria-label={tr(visible ? 'authHidePassword' : 'authShowPassword')} aria-pressed={visible}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />
          {visible && <path d="m3 3 18 18" />}
        </svg>
      </button>}
    </div>
  </div>
}

function PrimaryButton({ onClick, loading, children }: { onClick: () => void; loading?: boolean; children: React.ReactNode }) {
  return <button type="button" className={`sh-btn primary lg ${styles.submit}`} onClick={onClick} disabled={loading} aria-busy={loading}>
    {loading && <span className={styles.spinner} aria-hidden="true" />}{children}
  </button>
}

function MsgBox({ type, text }: { type: MsgType; text: string }) {
  if (!text) return null
  return <div className={`${styles.message} ${type === 'error' ? styles.error : styles.success}`}
    role={type === 'error' ? 'alert' : 'status'}>{text}</div>
}

function LinkBtn({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className={styles.link}>{children}</button>
}

// ─── Forms ────────────────────────────────────────────────────────────────────

function LoginForm({ onRedirect, onForgot, onBack, tr }: {
  onRedirect: (r: string) => void; onForgot: () => void; onBack: () => void
  tr: (k: string) => string
}) {
  const [loading, setLoading] = useState(false)
  const [msg, setMsg] = useState<{ type: MsgType; text: string }>({ type: '', text: '' })

  async function handle() {
    const email = (document.getElementById('l-email') as HTMLInputElement).value.trim()
    const password = (document.getElementById('l-pass') as HTMLInputElement).value
    setMsg({ type: '', text: '' })
    if (!email || !password) { setMsg({ type: 'error', text: tr('loginErrEmpty') }); return }
    setLoading(true)
    try {
      await djangoJson('/api/v1/auth/login/', 'POST', { email, password })
      window.dispatchEvent(new Event('nstore-session'))
      onRedirect('/cabinet')
    } catch (error) { setMsg({ type: 'error', text: (error as Error).message }) }
    finally { setLoading(false) }
  }

  return (
    <>
      <InputField id="l-email" type="email" placeholder={tr('loginEmail')} icon={<IconEmail />} onEnter={handle} />
      <InputField id="l-pass" type="password" placeholder={tr('loginPassword')} icon={<IconLock />} onEnter={handle} />

      <div style={{ textAlign: 'right', marginBottom: 20, marginTop: -4 }}>
        <LinkBtn onClick={onForgot}>{tr('loginForgot')}</LinkBtn>
      </div>

      <PrimaryButton onClick={handle} loading={loading}>{loading ? tr('loginLoading') : tr('loginBtn')}</PrimaryButton>
      <MsgBox {...msg} />

      <div style={{ textAlign: 'center', marginTop: 20 }}>
        <LinkBtn onClick={onBack}>{tr('loginRegLink')}</LinkBtn>
      </div>
    </>
  )
}

function AuthChoice({ onPassword, tr }: { onPassword: () => void; tr: (k: string) => string }) {
  function handle() {
    const params = new URLSearchParams({ next: '/cabinet' })
    const invite = new URLSearchParams(window.location.search).get('invite')
    if (invite) params.set('invite', invite)
    window.location.assign(`/api/v1/auth/google/?${params.toString()}`)
  }

  return (
    <>
      <button type="button" className={styles.googleButton} onClick={handle}>
        <IconGoogle />
        <span>{tr('registerGoogle')}</span>
      </button>
      <button type="button" className={styles.passwordLoginButton} onClick={onPassword}>{tr('loginWithPassword')}</button>
    </>
  )
}

function ForgotForm({ onSent, onBack, tr }: { onSent: () => void; onBack: () => void; tr: (k: string) => string }) {
  const [loading, setLoading] = useState(false)
  const [msg, setMsg] = useState<{ type: MsgType; text: string }>({ type: '', text: '' })

  async function handle() {
    const email = (document.getElementById('f-email') as HTMLInputElement).value.trim()
    setMsg({ type: '', text: '' })
    if (!email) { setMsg({ type: 'error', text: tr('forgotErrEmpty') }); return }
    setLoading(true)
    try {
      await djangoJson('/api/v1/auth/password/reset/', 'POST', { email })
      onSent()
    } catch (error) { setMsg({ type: 'error', text: (error as Error).message }) }
    finally { setLoading(false) }
  }

  return (
    <>
      <div style={{ fontSize: 13, color: 'var(--sh-t2)', marginBottom: 20, lineHeight: 1.6 }}>
        {tr('forgotDesc')}
      </div>
      <InputField id="f-email" type="email" placeholder={tr('loginEmail')} icon={<IconEmail />} onEnter={handle} />
      <PrimaryButton onClick={handle} loading={loading}>{loading ? tr('forgotLoading') : tr('forgotBtn')}</PrimaryButton>
      <MsgBox {...msg} />
      <div style={{ textAlign: 'center', marginTop: 20 }}>
        <LinkBtn onClick={onBack}>{tr('back')}</LinkBtn>
      </div>
    </>
  )
}

function SentScreen({ onBack, tr }: { onBack: () => void; tr: (k: string) => string }) {
  return (
    <div style={{ textAlign: 'center' }}>

      <div style={{ fontSize: 13, color: 'var(--sh-t2)', lineHeight: 1.6, marginBottom: 28 }}>
        {tr('sentDesc')}
      </div>
      <PrimaryButton onClick={onBack}>{tr('sentBack')}</PrimaryButton>
    </div>
  )
}

function NewPassForm({ onRedirect, tr }: { onRedirect: (r: string) => void; tr: (k: string) => string }) {
  const [loading, setLoading] = useState(false)
  const [msg, setMsg] = useState<{ type: MsgType; text: string }>({ type: '', text: '' })

  async function handle() {
    const p1 = (document.getElementById('np-1') as HTMLInputElement).value
    const p2 = (document.getElementById('np-2') as HTMLInputElement).value
    setMsg({ type: '', text: '' })
    if (p1.length < 8) { setMsg({ type: 'error', text: tr('newpassErrShort') }); return }
    if (p1 !== p2) { setMsg({ type: 'error', text: tr('newpassErrMatch') }); return }
    setLoading(true)
    try {
      const params = new URLSearchParams(window.location.search)
      await djangoJson('/api/v1/auth/password/confirm/', 'POST', { uid: params.get('uid'), token: params.get('token'), password: p1 })
      window.location.assign('/login')
    } catch (error) { setMsg({ type: 'error', text: (error as Error).message }) }
    finally { setLoading(false) }
  }

  return (
    <>
      <div style={{ fontSize: 13, color: 'var(--sh-t2)', marginBottom: 20 }}>{tr('newpassDesc')}</div>
      <InputField id="np-1" type="password" placeholder={tr('newpassNew')} icon={<IconLock />} />
      <InputField id="np-2" type="password" placeholder={tr('newpassRepeat')} icon={<IconLock />} onEnter={handle} />
      <PrimaryButton onClick={handle} loading={loading}>{loading ? tr('newpassLoading') : tr('newpassBtn')}</PrimaryButton>
      <MsgBox {...msg} />
    </>
  )
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function LoginPage() {
  const [tab, setTab] = useState<Tab>('choice')
  const navigate = useNavigate()
  const redirected = useRef(false)
  const { tr } = useLanguage()
  const [googleError, setGoogleError] = useState('')

  function redirect(route: string) {
    if (redirected.current) return
    redirected.current = true
    const next = new URLSearchParams(window.location.search).get('next')
    navigate(route === '/cabinet' && next === '/manage' ? '/manage' : route, { replace: true })
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('token')) setTab('newpass')
    if (params.get('google_error')) setGoogleError(tr('googleAuthError'))
  }, [])

  const TITLES: Partial<Record<Tab, string>> = {
    login:    tr('loginTitle'),
    forgot:   tr('forgotTitle'),
    sent:     '',
    newpass:  tr('newpassTitle'),
  }

  const title = TITLES[tab]

  const t = (k: string) => tr(k as Parameters<typeof tr>[0])

  return (
    <div className={`sh ${styles.page}`}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link href="/" className="sh-logo" aria-label="nStore">nStore</Link>
          <div className={styles.headerActions}>
            <Link href="/" className={styles.catalogLink}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m14 6-6 6 6 6" /></svg>
              {tr('authCatalog')}
            </Link>
            <LangSwitch />
          </div>
        </div>
      </header>
      <main className={styles.main}>
        <section className={`${styles.card} ${tab === 'choice' ? styles.choiceCard : ''}`} aria-label={tr('authAccount')}>
          {tab !== 'choice' && <div className={styles.heading}>
            <h1>{title || tr('sentTitle')}</h1>
          </div>}
          <div key={tab} className={styles.form}>
            {googleError && <MsgBox type="error" text={googleError} />}
            {tab === 'choice' && <AuthChoice onPassword={() => setTab('login')} tr={t} />}
            {tab === 'login' && <LoginForm onRedirect={redirect} onForgot={() => setTab('forgot')} onBack={() => setTab('choice')} tr={t} />}
            {tab === 'forgot' && <ForgotForm onSent={() => setTab('sent')} onBack={() => setTab('login')} tr={t} />}
            {tab === 'sent' && <SentScreen onBack={() => setTab('login')} tr={t} />}
            {tab === 'newpass' && <NewPassForm onRedirect={redirect} tr={t} />}
          </div>
        </section>
      </main>
    </div>
  )
}
