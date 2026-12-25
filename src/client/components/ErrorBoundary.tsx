import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';

export interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  showDetails: boolean;
}

/**
 * ErrorBoundary giao diện Cyberpunk glassmorphism giúp ứng dụng tự phục hồi khi có lỗi runtime.
 */
// @trace: REQ-010, REQ-013
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    showDetails: false,
  };

  public static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || 'Đã xảy ra lỗi không xác định trên sân khấu.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[KTVgo ErrorBoundary]', error, info.componentStack);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleGoHome = (): void => {
    this.setState({ hasError: false, errorMessage: '', showDetails: false });
    window.location.href = '/';
  };

  private toggleDetails = (): void => {
    this.setState((prev) => ({ showDetails: !prev.showDetails }));
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-[#090514] p-5 text-slate-100">
        {/* Ambient neon backdrop */}
        <div className="pointer-events-none absolute -top-24 left-1/4 h-72 w-72 rounded-full bg-pink-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 right-1/4 h-72 w-72 rounded-full bg-cyan-500/20 blur-3xl" />

        <div className="glass-panel relative z-10 w-full max-w-md rounded-3xl p-7 text-center space-y-5">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-pink-500/40 bg-pink-500/15 text-pink-400 shadow-lg shadow-pink-500/20">
            <AlertTriangle className="h-8 w-8" />
          </div>

          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold text-white">
              Sân khấu vừa gặp sự cố nhỏ
            </h1>
            <p className="text-sm leading-relaxed text-slate-300">
              Đừng lo nhé! Kết nối phòng VIP của bạn vẫn an toàn. Hãy tải lại sân khấu để tiếp tục
              cuộc vui ngay.
            </p>
          </div>

          {this.state.errorMessage && (
            <div className="text-left">
              <button
                type="button"
                onClick={this.toggleDetails}
                className="text-xs font-medium text-cyan-300 underline decoration-cyan-400/50 hover:text-cyan-200"
              >
                {this.state.showDetails ? 'Ẩn chi tiết kỹ thuật' : 'Xem chi tiết kỹ thuật'}
              </button>
              {this.state.showDetails && (
                <pre className="mt-2 max-h-28 overflow-auto rounded-xl border border-white/10 bg-black/55 p-3 font-mono text-[11px] text-rose-200 cyber-scrollbar">
                  {this.state.errorMessage}
                </pre>
              )}
            </div>
          )}

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={this.handleReload}
              className="neon-glow-pink flex flex-1 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-pink-500 via-purple-500 to-cyan-500 py-3 text-sm font-bold text-white transition hover:brightness-110"
            >
              <RotateCcw className="h-4 w-4" />
              Tải lại sân khấu
            </button>
            <button
              type="button"
              onClick={this.handleGoHome}
              className="flex items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-4 py-3 text-sm font-semibold text-slate-200 transition hover:bg-white/10"
            >
              <Home className="h-4 w-4" />
              Trang chủ
            </button>
          </div>
        </div>
      </div>
    );
  }
}
