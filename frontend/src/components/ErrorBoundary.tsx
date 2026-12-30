import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { reportError } from "@/lib/monitoring";

interface State {
  error: Error | null;
}

/** Catches a crash in one page so the rest of the app keeps working, and reports it */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportError(error, { componentStack: info.componentStack });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="flex min-h-dvh flex-col bg-court text-court-foreground" role="alert">
        <div className="h-16 border-b-4 border-line bg-court-deep" aria-hidden />
        <div className="shell my-auto py-12">
          <p className="type-display text-[clamp(7rem,26vw,18rem)] leading-[0.8] text-line" aria-hidden>
            Fault
          </p>
          <h1 className="type-title mt-10 text-4xl sm:text-5xl">This page hit a problem</h1>
          <p className="mt-4 max-w-[60ch] text-court-muted">
            Something unexpected went wrong while showing it. Reloading usually fixes it; if it keeps happening, tell the
            SAC desk what you were doing.
          </p>
          <div className="mt-8 flex flex-wrap gap-2">
            <Button variant="line" onClick={() => window.location.reload()}>
              Reload the page
            </Button>
            <Button variant="band" onClick={() => (window.location.href = "/")}>
              Go to the start
            </Button>
          </div>
        </div>
      </main>
    );
  }
}
