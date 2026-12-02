import React, { useEffect, useRef } from 'react';
import { AlertTriangle, RefreshCw, WifiOff } from 'lucide-react';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { isChunkLoadError } from '../utils/errors';

interface ErrorScreenProps {
  error: unknown;
  variant: 'page' | 'view';
  onRetry: () => void;
}

/** What the person sees instead of a blank page. Focus moves to the heading so screen readers announce it. */
function ErrorScreen({ error, variant, onRetry }: ErrorScreenProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);

  const downloadFailed = isChunkLoadError(error);
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const Icon = downloadFailed ? WifiOff : AlertTriangle;
  const title = downloadFailed
    ? offline
      ? 'You appear to be offline'
      : 'This page didn’t download'
    : 'Something went wrong';
  const description = downloadFailed
    ? 'Check your connection and reload. Your tenders and answers are saved on this device and will still be here.'
    : 'This page hit an unexpected error. Your tenders and answers are saved on this device. Try again, or reload if it keeps happening.';
  const detail = error instanceof Error ? error.message : String(error ?? '');

  const card = (
    <Card
      as="section"
      role="alert"
      aria-labelledby="error-screen-title"
      className="p-10 text-center max-w-lg w-full mx-auto"
    >
      <Icon className="w-9 h-9 mb-3 text-[#BE123C] mx-auto" aria-hidden="true" />
      <h2
        id="error-screen-title"
        ref={headingRef}
        tabIndex={-1}
        className="text-[16px] font-semibold text-[#0F172A] focus:outline-none"
      >
        {title}
      </h2>
      <p className="text-[13px] text-[#64748B] mt-1 max-w-md mx-auto">{description}</p>

      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        {downloadFailed ? (
          <Button onClick={() => window.location.reload()}>
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Reload page</span>
          </Button>
        ) : (
          <>
            <Button onClick={onRetry}>
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Try again</span>
            </Button>
            <Button variant="secondary" onClick={() => window.location.reload()}>
              Reload page
            </Button>
          </>
        )}
      </div>

      {detail && (
        <details className="mt-5 text-left">
          <summary className="cursor-pointer text-[12px] font-medium text-[#475569] hover:text-[#0F172A]">
            Technical details
          </summary>
          <pre className="mt-2 p-3 rounded-[6px] bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] leading-[16px] text-[#475569] whitespace-pre-wrap break-words font-mono max-h-40 overflow-auto">
            {detail}
          </pre>
        </details>
      )}
    </Card>
  );

  return variant === 'page' ? (
    <div className="min-h-screen w-full bg-canvas flex items-center justify-center p-6">{card}</div>
  ) : (
    <div className="mt-8 px-1">{card}</div>
  );
}

interface ErrorBoundaryProps {
  /** "page" replaces the whole screen; "view" replaces one page and leaves the sidebar usable. */
  variant?: 'page' | 'view';
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  error: unknown;
  failed: boolean;
}

/**
 * Catches render-time crashes and failed lazy-page downloads below it. It does not catch errors
 * thrown inside event handlers or async code. It never touches saved data, so a reload is safe.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, failed: false };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error, failed: true };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('TenderIQ view crashed:', error, info.componentStack);
  }

  private reset = () => this.setState({ error: null, failed: false });

  render() {
    if (!this.state.failed) return this.props.children;
    return <ErrorScreen error={this.state.error} variant={this.props.variant ?? 'view'} onRetry={this.reset} />;
  }
}
