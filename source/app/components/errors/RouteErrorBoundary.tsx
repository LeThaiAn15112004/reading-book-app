import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { FaultProbe } from '../../hooks/app/faultSwitch'
import { ErrorBoundary } from './ErrorBoundary'
import type { SaveOutcome } from './ErrorPage'

/** Spec 024 T018: one page boundary per route, cleared when the path changes ("Go back" / "Go to Library"). */
export function RouteErrorBoundary({
  place,
  children,
  onCaught,
}: {
  place: string
  children: ReactNode
  onCaught?: () => Promise<SaveOutcome>
}) {
  const { pathname } = useLocation()
  return (
    <ErrorBoundary place={place} size="page" resetKey={pathname} onCaught={onCaught}>
      <FaultProbe fault="l1:screen" />
      {children}
    </ErrorBoundary>
  )
}
