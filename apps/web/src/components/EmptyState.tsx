interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}

const DefaultIcon = () => (
  <svg width="48" height="48" viewBox="0 0 48 48" fill="none" stroke="var(--color-on-surface-muted)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <rect x="6" y="10" width="36" height="28" rx="3" />
    <line x1="6" y1="18" x2="42" y2="18" />
    <line x1="18" y1="26" x2="30" y2="26" />
    <line x1="18" y1="32" x2="26" y2="32" />
  </svg>
);

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'var(--space-12) var(--space-6)',
        textAlign: 'center',
      }}
    >
      <div style={{ marginBottom: 'var(--space-4)', opacity: 0.6 }}>
        {icon ?? <DefaultIcon />}
      </div>
      <h3
        style={{
          font: 'var(--font-title-lg)',
          color: 'var(--color-on-surface)',
          marginBottom: 'var(--space-2)',
        }}
      >
        {title}
      </h3>
      {description && (
        <p
          style={{
            font: 'var(--font-body-md)',
            color: 'var(--color-on-surface-muted)',
            maxWidth: 360,
            marginBottom: action ? 'var(--space-5)' : undefined,
          }}
        >
          {description}
        </p>
      )}
      {action}
    </div>
  );
}
