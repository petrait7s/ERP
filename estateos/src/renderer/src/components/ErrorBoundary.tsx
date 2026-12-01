import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Button, Text, Title3, MessageBar, MessageBarBody } from '@fluentui/react-components'
import { ErrorCircle48Regular, Copy20Regular, ArrowClockwise20Regular } from '@fluentui/react-icons'

interface Props {
  children: ReactNode
  /** Smaller inline fallback for a module/tab instead of the full crash screen. */
  inline?: boolean
  name?: string
}
interface State {
  error: Error | null
  info?: string
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }
  static getDerivedStateFromError(error: Error): State {
    return { error }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    this.setState({ info: info.componentStack ?? '' })
    console.error('UI error', error, info.componentStack)
  }
  copy = async () => {
    let diag = ''
    try {
      const r = await window.api.call('app.diagnostics')
      diag = r.ok ? String(r.data) : ''
    } catch {}
    await navigator.clipboard.writeText(`${this.state.error?.stack ?? this.state.error}\n${this.state.info ?? ''}\n\n${diag}`)
  }
  render() {
    if (!this.state.error) return this.props.children
    if (this.props.inline)
      return (
        <div style={{ padding: 24 }}>
          <MessageBar intent="error">
            <MessageBarBody>
              <b>{this.props.name ?? 'This screen'} ran into a problem.</b> {this.state.error.message}
            </MessageBarBody>
          </MessageBar>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <Button icon={<ArrowClockwise20Regular />} onClick={() => this.setState({ error: null })}>
              Try again
            </Button>
            <Button icon={<Copy20Regular />} onClick={this.copy}>
              Copy diagnostics
            </Button>
          </div>
        </div>
      )
    return (
      <div style={{ height: '100%', display: 'grid', placeItems: 'center', padding: 32 }}>
        <div style={{ maxWidth: 560, textAlign: 'center', display: 'grid', gap: 12, justifyItems: 'center' }}>
          <ErrorCircle48Regular color="#b3261e" />
          <Title3>Something went wrong</Title3>
          <Text>The application hit an unexpected error. Your saved data is safe and unsaved forms are kept as drafts.</Text>
          <Text size={200} style={{ fontFamily: 'monospace', opacity: 0.7 }}>
            {this.state.error.message}
          </Text>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button appearance="primary" icon={<ArrowClockwise20Regular />} onClick={() => location.reload()}>
              Restart window
            </Button>
            <Button icon={<Copy20Regular />} onClick={this.copy}>
              Copy diagnostics
            </Button>
          </div>
        </div>
      </div>
    )
  }
}
