import { Component, type ReactNode } from 'react'
import { reportError } from '../../hooks/app/errorReporter'
import { StartupErrorPage } from './StartupErrorPage'

/**
 * Spec 024 FR-018: the outermost boundary. Anything that escapes the route boundaries (providers, the router, the
 * chrome) or fails before the app's first screen ends here, on the start-up error page.
 */
export class StartupBoundary extends Component<{ failed: boolean; children: ReactNode }, { failed: boolean }> {
  state = { failed: this.props.failed }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    reportError(error, { layer: 'L1', place: 'startup' })
  }
  render() {
    return this.state.failed ? <StartupErrorPage /> : this.props.children
  }
}
