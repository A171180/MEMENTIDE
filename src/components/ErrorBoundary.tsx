import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Uncaught application error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'grid',
            placeItems: 'center',
            padding: '24px',
            background: '#071C18',
            color: '#E9E6D4',
            textAlign: 'center',
          }}
        >
          <div style={{ maxWidth: 420 }}>
            <h1 style={{ fontSize: 32, fontWeight: 600, marginBottom: 12 }}>
              Something rippled out of place.
            </h1>
            <p style={{ opacity: 0.8, marginBottom: 24, fontSize: 15 }}>
              {this.state.message}
            </p>
            <button
              type="button"
              className="solid"
              onClick={() => window.location.reload()}
            >
              Reload Stillwater
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
