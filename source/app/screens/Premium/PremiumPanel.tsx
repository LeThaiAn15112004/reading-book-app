import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { PREMIUM_FEATURES, hasPremium, type MessageKey, type PremiumFeature, type PremiumPlan } from '@core'
import { PRIVACY_POLICY_URL, TERMS_OF_USE_URL } from '@core/config'
import { appApi } from '../../bridge'
import { useFormat, useT } from '../../i18n'
import { usePremiumStore, type PremiumNotice } from '../../hooks/app/premiumStore'

/**
 * The ONE Premium screen (spec 025 FR-016 / FR-018, contracts/premium-ui.md), shown as the Settings section on the
 * computer and as its own page under More on the phone. Prices only ever come from the store's offers.
 */
const BENEFIT_KEYS: Record<PremiumFeature, MessageKey> = {
  noAds: 'premium.benefits.noAds',
  translation: 'premium.benefits.translation',
  transcription: 'premium.benefits.transcription',
  pdfAdvancedTools: 'premium.benefits.pdfAdvancedTools',
  readAloudExtras: 'premium.benefits.readAloudExtras',
  miniPlayer: 'premium.benefits.miniPlayer',
  readingStats: 'premium.benefits.readingStats',
}

function noticeKey(notice: NonNullable<PremiumNotice>): MessageKey {
  switch (notice.kind) {
    case 'purchased':
      return 'premium.notice.purchased'
    case 'pending':
      return 'premium.notice.pending'
    case 'restored':
      return 'premium.notice.restored'
    case 'nothing_to_restore':
      return 'premium.notice.nothingToRestore'
    case 'error':
      return notice.code === 'NOT_ALLOWED' ? 'premium.notice.notAllowed' : notice.code === 'NETWORK' ? 'premium.notice.network' : 'premium.notice.error'
  }
}

function openLink(url: string) {
  void appApi.openExternalLink(url).catch(() => undefined)
}

function CheckIcon() {
  return (
    <svg className="size-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m4.5 12.75 6 6 9-13.5" />
    </svg>
  )
}

export function PremiumPanel() {
  const t = useT()
  const format = useFormat()
  const entitlement = usePremiumStore((s) => s.entitlement)
  const available = usePremiumStore((s) => s.available)
  const plans = usePremiumStore((s) => s.plans)
  const offersError = usePremiumStore((s) => s.offersError)
  const activity = usePremiumStore((s) => s.activity)
  const notice = usePremiumStore((s) => s.notice)
  const [chosen, setChosen] = useState<PremiumPlan | null>(null)
  const planRefs = useRef<Partial<Record<PremiumPlan, HTMLButtonElement | null>>>({})
  const [noTranscription, setNoTranscription] = useState(false)
  const benefits = PREMIUM_FEATURES.filter((feature) => !(noTranscription && feature === 'transcription'))
  const owned = hasPremium(entitlement.state)
  const unavailable = entitlement.reason === 'unavailable' || entitlement.reason === 'feature_off'

  useEffect(() => {
    const store = usePremiumStore.getState()
    void store.refresh()
    void store.loadOffers()
    return () => store.clearNotice()
  }, [])

  // Never offer what this build cannot do: a Mac without a bundled decoder has no transcription (App Review 2.1).
  useEffect(() => {
    let alive = true
    void appApi
      .getAppInfo()
      .then((info) => {
        if (alive) setNoTranscription(info.platform === 'darwin' && info.transcriptionSupported === false)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  const selected: PremiumPlan = chosen ?? plans?.preselected ?? 'yearly'
  const busy = activity === 'buying' || activity === 'restoring'

  function onPlanKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (!plans || !['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.preventDefault()
    const order = plans.offers.map((o) => o.plan)
    const next = order[(order.indexOf(selected) + 1) % order.length]!
    setChosen(next)
    planRefs.current[next]?.focus()
  }

  if (unavailable && !owned) {
    return (
      <section className="premium">
        <div className="premium-status" data-state="unavailable">
          <p className="premium-status__title">{t('premium.unavailable.title')}</p>
          <p>{t('premium.unavailable.body')}</p>
        </div>
      </section>
    )
  }

  return (
    <section className="premium" aria-busy={busy}>
      <header className="premium-hero">
        <div className="premium-hero__icon" aria-hidden>
          <svg className="size-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
            <path d="M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 0 0-3.09 3.09ZM18.259 8.715 18 9.75l-.259-1.035a3.375 3.375 0 0 0-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 0 0 2.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 0 0 2.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 0 0-2.456 2.456Z" />
          </svg>
        </div>
        <h2 className="premium-hero__title">{t('premium.hero.title')}</h2>
        <p className="premium-hero__lead">{t('premium.hero.lead')}</p>
      </header>

      {notice ? (
        <p className="premium-notice" role="status">
          {t(noticeKey(notice))}
        </p>
      ) : null}

      {owned || entitlement.state === 'pending' ? (
        <div className="premium-status" data-state={entitlement.state}>
          <p className="premium-status__title">
            {t(entitlement.state === 'grace' ? 'premium.status.grace' : entitlement.state === 'pending' ? 'premium.status.pending' : 'premium.status.premium')}
          </p>
          {entitlement.renewsOrExpiresAt ? <p>{t('premium.status.renews', { date: format.date(Date.parse(entitlement.renewsOrExpiresAt), 'long') })}</p> : null}
          {entitlement.offline ? <p className="premium-status__hint">{t('premium.status.offline')}</p> : null}
          {owned ? (
            <button type="button" className="premium-secondary" onClick={() => void usePremiumStore.getState().manage()}>
              {t('premium.status.manage')}
            </button>
          ) : null}
        </div>
      ) : null}

      <ul className="premium-benefits">
        {benefits.map((feature) => (
          <li key={feature}>
            <CheckIcon />
            <span>{t(BENEFIT_KEYS[feature])}</span>
          </li>
        ))}
      </ul>

      {owned ? null : (
        <>
          {plans ? (
            <div className="premium-plans" role="radiogroup" aria-label={t('premium.plans.groupAria')}>
              {plans.offers.map((offer) => {
                const checked = offer.plan === selected
                return (
                  <button
                    key={offer.plan}
                    ref={(el) => {
                      planRefs.current[offer.plan] = el
                    }}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    tabIndex={checked ? 0 : -1}
                    className="premium-plan"
                    onClick={() => setChosen(offer.plan)}
                    onKeyDown={onPlanKey}
                  >
                    {offer.plan === 'yearly' && plans.yearlySavingPercent !== null ? (
                      <span className="premium-plan__badge">{t('premium.plans.saving', { percent: plans.yearlySavingPercent })}</span>
                    ) : null}
                    <span className="premium-plan__name">{t(offer.plan === 'yearly' ? 'premium.plans.yearly' : 'premium.plans.monthly')}</span>
                    <span className="premium-plan__price">
                      {t(offer.plan === 'yearly' ? 'premium.plans.perYear' : 'premium.plans.perMonth', { price: offer.formattedPrice })}
                    </span>
                    {offer.plan === 'monthly' ? <span className="premium-plan__per">{t('premium.plans.cancelAnytime')}</span> : null}
                  </button>
                )
              })}
            </div>
          ) : offersError ? (
            <p className="premium-legal">
              {t('premium.plans.unavailable')}{' '}
              <button type="button" className="premium-link" onClick={() => void usePremiumStore.getState().loadOffers()}>
                {t('premium.plans.retry')}
              </button>
            </p>
          ) : (
            <p className="premium-legal">{t('premium.plans.loading')}</p>
          )}

          <div className="premium-footer">
            <button
              type="button"
              className="premium-cta"
              disabled={!plans || busy || entitlement.state === 'pending' || !available}
              onClick={() => void usePremiumStore.getState().buy(selected)}
            >
              {busy
                ? t('premium.cta.working')
                : entitlement.state === 'pending'
                  ? t('premium.cta.pending')
                  : t(selected === 'yearly' ? 'premium.cta.subscribeYearly' : 'premium.cta.subscribeMonthly')}
            </button>
          </div>
        </>
      )}

      <div className="premium-legal">
        {owned ? null : <p>{t('premium.legal.autoRenew')}</p>}
        <p>
          <button type="button" className="premium-link" disabled={busy} onClick={() => void usePremiumStore.getState().restore()}>
            {t('premium.legal.restore')}
          </button>
          {' · '}
          <button type="button" className="premium-link" onClick={() => openLink(TERMS_OF_USE_URL)}>
            {t('premium.legal.terms')}
          </button>
          {' · '}
          <button type="button" className="premium-link" onClick={() => openLink(PRIVACY_POLICY_URL)}>
            {t('premium.legal.privacy')}
          </button>
        </p>
      </div>
    </section>
  )
}
