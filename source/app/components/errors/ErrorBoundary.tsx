import { Component, type ErrorInfo, type ReactNode } from 'react'
import type { CaughtError } from '@core'
import { reportError } from '../../hooks/app/errorReporter'
import { ErrorPage, type SaveOutcome } from './ErrorPage'
import { InlineErrorBox } from './InlineErrorBox'
import { MinimalErrorFallback } from './MinimalErrorFallback'

type Props = {
  /** Stable place id for the log (`route.reader`, `reader.sidebar.notes`…). */
  place: string
  size: 'inline' | 'page'
  children: ReactNode
  /** A change (e.g. the route path) clears the error and the retry count. */
  resetKey?: string
  /** Reader: save the session and pending edits before the fallback says whether the latest change was saved. */
  onCaught?: () => Promise<SaveOutcome>
}

type State = { failed: boolean; caught: CaughtError | null; retryCount: number; saved: SaveOutcome; resetKey?: string }

/**
 * Spec 024 FR-001 / FR-002: contains a drawing error to the smallest part — an inline box for a panel, an error page
 * for a screen — so the rest of the app keeps working. The fallback itself is guarded (FR-017).
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, caught: null, retryCount: 0, saved: null, resetKey: this.props.resetKey }

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true }
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    if (props.resetKey !== state.resetKey) {
      return { failed: false, caught: null, retryCount: 0, saved: null, resetKey: props.resetKey }
    }
    return null
  }

  componentDidCatch(error: unknown, _info: ErrorInfo): void {
    const caught = reportError(error, { layer: 'L1', place: this.props.place })
    this.setState({ caught })
    const onCaught = this.props.onCaught
    if (onCaught) {
      onCaught()
        .then((saved) => this.setState({ saved }))
        .catch(() => this.setState({ saved: 'notSaved' }))
    }
  }

  private retry = () => this.setState((s) => ({ failed: false, caught: null, saved: null, retryCount: s.retryCount + 1 }))
  private reopen = () => this.setState({ failed: false, caught: null, saved: null, retryCount: 0 })

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <FallbackGuard>
        {this.props.size === 'page' ? (
          <ErrorPage
            caught={this.state.caught}
            retryCount={this.state.retryCount}
            onRetry={this.retry}
            onReopen={this.reopen}
            saved={this.state.saved}
          />
        ) : (
          <InlineErrorBox caught={this.state.caught} retryCount={this.state.retryCount} onRetry={this.retry} />
        )}
      </FallbackGuard>
    )
  }
}

/** FR-017: an error inside the error UI shows the minimal message, never a loop. */
class FallbackGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? <MinimalErrorFallback /> : this.props.children
  }
}
