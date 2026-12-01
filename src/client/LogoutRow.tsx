/** Gateway logout action contributed as the final General settings row. */
import { useEffect, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { logoutWithGateway, probeGateway, returnToLoginAfterLogout } from './gatewayAuth.ts'
import css from './LogoutRow.module.css'

/** Full component props: the General-row runtime share and login copy. */
export type LogoutRowProps = PropsLocale<'login'>

/**
 * Render logout only when this origin has an authenticated gateway session.
 * @param props - composed slot props.
 * @returns the logout row, or null without a gateway session.
 */
export function LogoutRow({ t }: LogoutRowProps) {
  const [user, setUser] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let mounted = true
    void probeGateway().then((result) => {
      if (mounted) setUser(result.kind === 'authenticated' ? result.user : null)
    })
    return () => { mounted = false }
  }, [])

  if (user === null) return null

  const submit = (): void => {
    setSubmitting(true)
    setError(null)
    void logoutWithGateway().then((result) => {
      if (result.ok) {
        returnToLoginAfterLogout()
        return
      }
      setSubmitting(false)
      setError(result.error || t('logoutFailed'))
    })
  }

  return (
    <div className={css.row} data-logout-row>
      <div className={css.rowText}>
        <div className={css.title}>{t('currentLogin')}</div>
        <div className={css.description}>{user}</div>
        {error !== null && <div className={css.error} role="alert">{error}</div>}
      </div>
      <Button
        variant="outline"
        className={css.logoutButton}
        disabled={submitting}
        aria-busy={submitting}
        onClick={submit}
      >
        {submitting ? t('loggingOut') : t('logout')}
      </Button>
    </div>
  )
}
