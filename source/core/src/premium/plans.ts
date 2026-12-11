/** Spec 025 FR-013 / FR-018: how the two plans are presented. Prices always come from the store. */
import type { PremiumPlan } from '../config/premium-products.js'

export interface PlanOffer {
  plan: PremiumPlan
  period: 'P1M' | 'P1Y'
  formattedPrice: string
  priceMicros: number
  currency: string
}

export interface PlanView {
  offers: PlanOffer[]
  preselected: PremiumPlan
  /** Whole percent saved by the yearly plan against 12 monthly payments; null when it cannot be computed. */
  yearlySavingPercent: number | null
}

const PERIOD: Record<PremiumPlan, PlanOffer['period']> = { monthly: 'P1M', yearly: 'P1Y' }

export function planView(raw: readonly PlanOffer[]): PlanView {
  const valid = raw.filter((o) => PERIOD[o.plan] === o.period && Number.isFinite(o.priceMicros) && o.priceMicros > 0)
  const monthly = valid.find((o) => o.plan === 'monthly')
  const yearly = valid.find((o) => o.plan === 'yearly')
  const offers = [yearly, monthly].filter((o): o is PlanOffer => o !== undefined)
  let saving: number | null = null
  if (monthly && yearly && monthly.currency === yearly.currency) {
    const full = monthly.priceMicros * 12
    const pct = Math.floor(((full - yearly.priceMicros) / full) * 100)
    saving = pct > 0 ? pct : null
  }
  return { offers, preselected: yearly ? 'yearly' : 'monthly', yearlySavingPercent: saving }
}
