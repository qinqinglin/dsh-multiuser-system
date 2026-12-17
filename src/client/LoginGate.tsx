/** Full-viewport login form over the assembled Web shell. */

import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { Button, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import type { HostObservable, InjectFace, PropsLocale, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import {
  enterAppAfterLogin,
  loginWithGateway,
  registerWithGateway,
  type GatewayProbe,
} from './gatewayAuth.ts'
import type { LoginGateKey } from './locales.ts'
import type { createLoginGateStore } from './stores.ts'
import { OnboardingSurface } from './OnboardingSurface.tsx'
import css from './LoginGate.module.css'
import loginHero from './assets/login-hero.webp?dataurl'
import welcomeSparkle from './assets/welcome-sparkle.svg?dataurl'
import { startPresence } from './presence.ts'

const failures: Readonly<Record<string, LoginGateKey>> = {
  account_disabled: 'accountDisabled',
  registration_disabled: 'registrationDisabled',
  account_created_workspace_pending: 'workspacePending',
  account_directory_conflict: 'accountDirectoryConflict',
  workspace_unavailable: 'workspaceUnavailable',
  invalid_registration: 'invalidRegistration',
  rate_limited: 'retryLater',
  account_busy: 'retryLater',
}

const REMEMBERED_ACCOUNT_KEY = 'dsh.login.remembered-phone'

/** Read the remembered account without making storage availability part of login. */
function readRememberedAccount(): string {
  try {
    return localStorage.getItem(REMEMBERED_ACCOUNT_KEY) ?? ''
  } catch {
    return ''
  }
}

/** Persist only the account name; passwords remain browser-managed. */
function updateRememberedAccount(account: string, remember: boolean): void {
  const update = remember
    ? () => { localStorage.setItem(REMEMBERED_ACCOUNT_KEY, account) }
    : () => { localStorage.removeItem(REMEMBERED_ACCOUNT_KEY) }
  try {
    update()
  } catch {
    // Browser storage can be unavailable; a valid gateway login still succeeds.
  }
}

type LoginGateInjected = {
  checkGateway: () => Promise<GatewayProbe>
  verifySession: () => void
  hooks: { sessionExpired: HostObservable<boolean> }
}

/** Composed login-gate props: store, copy, and the injected gateway session state. */
export type LoginGateProps =
  PropsStore<ReturnType<typeof createLoginGateStore>>
  & PropsLocale<'login'>
  & InjectFace<LoginGateInjected>

/**
 * Cover the shell until the multi-user Host confirms a browser session.
 * @param props - overlay runtime share, store actions, and login copy.
 * @returns the takeover, or null once the gate is open.
 */
export function LoginGate({
  useStore, actions, checkGateway, useSessionExpired, verifySession, t,
}: LoginGateProps): ReactNode {
  const phase = useStore(state => state.phase)
  const expired = useSessionExpired(value => value)
  useEffect(() => phase === 'open' && !expired ? startPresence(fetch, verifySession) : undefined,
    [expired, phase, verifySession])
  const view = useStore(state => state.view)
  const error = useStore(state => state.error)
  const [initialAccount] = useState(readRememberedAccount)
  const [account, setAccount] = useState(initialAccount)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [rememberAccount, setRememberAccount] = useState(initialAccount !== '')
  const [submitting, setSubmitting] = useState(false)
  const accountId = useId()
  const passwordId = useId()
  const confirmId = useId()
  const titleId = useId()
  const errorId = useId()

  useEffect(() => {
    let cancelled = false
    void checkGateway().then((probe) => {
      if (cancelled) return
      if (probe.kind === 'authenticated') actions.open()
      else {
        actions.showLogin()
        if (probe.kind !== 'unauthenticated') actions.setError(t('authUnavailable'))
      }
    })
    return () => { cancelled = true }
  }, [actions, checkGateway, t])

  if (expired) {
    return (
      <OnboardingSurface>
        <main className={css.expiredStage} data-login-expired="">
          <div className={css.card}>
            <h1 className={css.title}>{t('sessionExpired')}</h1>
            <p className={css.expiredMessage} role="alert">{t('sessionExpiredHint')}</p>
            <Button type="button" variant="primary" className={css.submit} autoFocus
              onClick={() => { globalThis.location.reload() }}>
              {t('refreshToLogin')}
            </Button>
          </div>
        </main>
      </OnboardingSurface>
    )
  }

  if (phase === 'open') return null

  if (phase === 'checking') {
    return (
      <OnboardingSurface>
        <div className={css.stage} data-login-gate-checking="" />
      </OnboardingSurface>
    )
  }

  const handleLoginSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    if (submitting) return
    setSubmitting(true)
    void loginWithGateway(account, password).then((result) => {
      setSubmitting(false)
      if (!result.ok) {
        actions.setError(result.status === 401 ? t('invalidCredentials') : t(failures[result.code ?? ''] ?? 'failed'))
        return
      }
      updateRememberedAccount(result.user, rememberAccount)
      enterAppAfterLogin()
    })
  }

  const handleRegisterSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    if (submitting) return
    if (password !== confirmPassword) {
      actions.setError(t('mismatch'))
      return
    }
    setSubmitting(true)
    void registerWithGateway(account, password).then((result) => {
      setSubmitting(false)
      if (!result.ok) {
        actions.setError(t(failures[result.code ?? ''] ?? (result.status === 409 ? 'accountTaken' : 'registerFailed')))
        return
      }
      enterAppAfterLogin()
    })
  }

  const goRegister = (): void => {
    setPassword('')
    setConfirmPassword('')
    actions.showRegister()
  }
  const goLogin = (): void => {
    setPassword('')
    setConfirmPassword('')
    actions.showLogin()
  }

  return (
    <OnboardingSurface>
      <div className={css.stage}>
        <img className={css.hero} src={loginHero} alt={t('heroAlt')} />
        <main className={css.authPane}>
          <div className={css.card} data-login-gate="" data-login-gate-view={view}>
            {view === 'register' ? (
              <>
                <div className={css.titleRow}>
                  <h1 id={titleId} className={css.title}>{t('registerTitle')}</h1>
                  <img className={css.sparkle} src={welcomeSparkle} alt="" aria-hidden="true" />
                </div>
                <form className={css.form} aria-labelledby={titleId} onSubmit={handleRegisterSubmit}>
                  <label className={css.field} htmlFor={accountId}>
                    <span className={css.label}>{t('account')}</span>
                    <Input
                      id={accountId}
                      className={css.input as string}
                      type="text"
                      autoComplete="username"
                      autoFocus
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder={t('accountPlaceholder')}
                      value={account}
                      onChange={(event) => { setAccount(event.target.value) }}
                    />
                  </label>
                  <label className={css.field} htmlFor={passwordId}>
                    <span className={css.label}>{t('password')}</span>
                    <Input
                      id={passwordId}
                      className={css.input as string}
                      type="password"
                      autoComplete="new-password"
                      placeholder={t('passwordPlaceholder')}
                      value={password}
                      onChange={(event) => { setPassword(event.target.value) }}
                    />
                  </label>
                  <label className={css.field} htmlFor={confirmId}>
                    <span className={css.label}>{t('confirmPassword')}</span>
                    <Input
                      id={confirmId}
                      className={css.input as string}
                      type="password"
                      autoComplete="new-password"
                      placeholder={t('confirmPasswordPlaceholder')}
                      value={confirmPassword}
                      onChange={(event) => { setConfirmPassword(event.target.value) }}
                    />
                  </label>
                  {error !== null && error !== '' ? (
                    <p id={errorId} className={css.error} role="alert">{error}</p>
                  ) : null}
                  <Button type="submit" variant="primary" className={css.submit} disabled={submitting}>
                    {t('registerSubmit')}
                  </Button>
                </form>
                <p className={css.accountPrompt}>
                  {t('hasAccount')}
                  <button type="button" className={css.switch} onClick={goLogin}>{t('backToLogin')}</button>
                </p>
              </>
            ) : (
              <>
                <div className={css.titleRow}>
                  <h1 id={titleId} className={css.title}>{t('title')}</h1>
                  <img className={css.sparkle} src={welcomeSparkle} alt="" aria-hidden="true" />
                </div>
                <form className={css.form} aria-labelledby={titleId} onSubmit={handleLoginSubmit}>
                  <label className={css.field} htmlFor={accountId}>
                    <span className={css.label}>{t('account')}</span>
                    <Input
                      id={accountId}
                      className={css.input as string}
                      type="text"
                      autoComplete="username"
                      autoFocus
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder={t('accountPlaceholder')}
                      value={account}
                      onChange={(event) => { setAccount(event.target.value) }}
                    />
                  </label>
                  <label className={css.field} htmlFor={passwordId}>
                    <span className={css.label}>{t('password')}</span>
                    <Input
                      id={passwordId}
                      className={css.input as string}
                      type="password"
                      autoComplete="current-password"
                      placeholder={t('passwordPlaceholder')}
                      value={password}
                      onChange={(event) => { setPassword(event.target.value) }}
                    />
                  </label>
                  <label className={css.remember}>
                    <input
                      className={css.checkbox}
                      type="checkbox"
                      checked={rememberAccount}
                      onChange={(event) => { setRememberAccount(event.target.checked) }}
                    />
                    <span>{t('rememberAccount')}</span>
                  </label>
                  {error !== null && error !== '' ? (
                    <p id={errorId} className={css.error} role="alert">{error}</p>
                  ) : null}
                  <Button type="submit" variant="primary" className={css.submit} disabled={submitting}>
                    {t('submit')}
                  </Button>
                </form>
                <p className={css.accountPrompt}>
                  {t('noAccount')}
                  <button type="button" className={css.switch} onClick={goRegister}>{t('register')}</button>
                </p>
              </>
            )}
          </div>
        </main>
      </div>
    </OnboardingSurface>
  )
}
