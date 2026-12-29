interface StatusBannerProps {
  tone: 'error' | 'empty' | 'cancelled' | 'info';
  title: string;
  message: string;
  onRetry?: () => void;
}

export function StatusBanner({ tone, title, message, onRetry }: StatusBannerProps) {
  return (
    <div className={`status-banner banner-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <div className="banner-body">
        <h3>{title}</h3>
        <p>{message}</p>
      </div>
      {onRetry && (
        <button type="button" className="btn btn-secondary" onClick={onRetry}>
          Try Again
        </button>
      )}
    </div>
  );
}
