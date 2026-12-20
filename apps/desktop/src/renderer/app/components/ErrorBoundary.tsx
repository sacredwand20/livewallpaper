import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Button, Card } from '../ui'

/**
 * Keeps one broken page from blanking the whole window: shows what happened and a way back.
 * Nothing is sent anywhere; the details stay in this window's developer console.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Page error', error, info.componentStack)
  }

  override render(): ReactNode {
    if (!this.state.error) return this.props.children
    return (
      <Card>
        <h1 className="text-base font-semibold">This page ran into a problem</h1>
        <p role="alert" className="mt-1 text-sm text-muted">
          {this.state.error.message || 'Something went wrong.'} Your pets and files are not affected.
        </p>
        <div className="mt-4 flex gap-2">
          <Button variant="primary" onClick={() => this.setState({ error: null })}>
            Try again
          </Button>
          <Button onClick={() => window.location.reload()}>Reload the window</Button>
        </div>
      </Card>
    )
  }
}
