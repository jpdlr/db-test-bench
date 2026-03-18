import type { CSSProperties } from 'react';

type BadgeVariant = 'connected' | 'disconnected' | 'running' | 'completed' | 'failed' | 'pending';

const variantStyles: Record<BadgeVariant, CSSProperties> = {
  connected: { backgroundColor: 'var(--color-success-container)', color: 'var(--color-success)' },
  disconnected: { backgroundColor: 'var(--color-surface-container)', color: 'var(--color-on-surface-muted)' },
  running: { backgroundColor: 'var(--color-primary-container)', color: 'var(--color-primary)' },
  completed: { backgroundColor: 'var(--color-success-container)', color: 'var(--color-success)' },
  failed: { backgroundColor: 'var(--color-error-container)', color: 'var(--color-error)' },
  pending: { backgroundColor: 'var(--color-warning-container)', color: 'var(--color-warning)' },
};

const labels: Record<BadgeVariant, string> = {
  connected: 'Connected',
  disconnected: 'Disconnected',
  running: 'Running',
  completed: 'Completed',
  failed: 'Failed',
  pending: 'Pending',
};

interface StatusBadgeProps {
  variant: BadgeVariant;
  label?: string;
}

export function StatusBadge({ variant, label }: StatusBadgeProps) {
  return (
    <span
      style={{
        ...variantStyles[variant],
        display: 'inline-flex',
        alignItems: 'center',
        gap: 'var(--space-1)',
        padding: '2px 10px',
        borderRadius: 'var(--radius-full)',
        font: 'var(--font-label-sm)',
        fontWeight: 500,
        whiteSpace: 'nowrap',
      }}
      data-testid={`badge-${variant}`}
    >
      {(variant === 'connected' || variant === 'running') && (
        <span
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            backgroundColor: 'currentColor',
            flexShrink: 0,
          }}
        />
      )}
      {label ?? labels[variant]}
    </span>
  );
}
