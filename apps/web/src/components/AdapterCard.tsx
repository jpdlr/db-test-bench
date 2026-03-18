import type { AdapterInfo, AdapterType } from '@db-test-bench/shared';
import { StatusBadge } from './StatusBadge';

interface AdapterCardProps {
  adapter: AdapterInfo;
  onConnect: (id: string) => void;
  onDisconnect: (id: string) => void;
}

const typeColors: Record<AdapterType, string> = {
  relational: '#6366f1',
  document: '#f59e0b',
  'key-value': '#10b981',
  realtime: '#ec4899',
};

export function AdapterCard({ adapter, onConnect, onDisconnect }: AdapterCardProps) {
  const canConnect = adapter.status !== 'planned';

  return (
    <div className="card adapter-card" data-testid={`adapter-card-${adapter.id}`}>
      <div
        className="adapter-card__header"
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          marginBottom: 'var(--space-3)',
        }}
      >
        <div className="adapter-card__summary">
          <h3 style={{ font: 'var(--font-title-lg)', color: 'var(--color-on-surface)', marginBottom: 'var(--space-1)' }}>
            {adapter.name}
          </h3>
          <span
            style={{
              display: 'inline-block',
              padding: '1px 8px',
              borderRadius: 'var(--radius-full)',
              font: 'var(--font-label-sm)',
              color: '#fff',
              backgroundColor: typeColors[adapter.type],
            }}
          >
            {adapter.type}
          </span>
          <span
            style={{
              display: 'inline-block',
              padding: '1px 8px',
              borderRadius: 'var(--radius-full)',
              font: 'var(--font-label-sm)',
              color: 'var(--color-on-surface-muted)',
              backgroundColor: 'var(--color-surface-variant)',
              marginLeft: 'var(--space-2)',
            }}
          >
            {adapter.deployment}
          </span>
        </div>
        <StatusBadge variant={adapter.connected ? 'connected' : 'disconnected'} />
      </div>

      <p
        className="adapter-card__description"
        style={{
          font: 'var(--font-body-md)',
          color: 'var(--color-on-surface-variant)',
          marginBottom: 'var(--space-4)',
          minHeight: 40,
        }}
      >
        {adapter.description}
      </p>

      {adapter.supportsSubscriptions && (
        <p
          style={{
            font: 'var(--font-label-sm)',
            color: 'var(--color-on-surface-muted)',
            marginBottom: 'var(--space-3)',
          }}
        >
          Supports real-time subscriptions
        </p>
      )}

      <button
        className={`btn btn--sm ${adapter.connected ? 'btn--danger' : 'btn--primary'}`}
        onClick={() => (adapter.connected ? onDisconnect(adapter.id) : onConnect(adapter.id))}
        disabled={!canConnect}
      >
        {adapter.connected ? 'Disconnect' : canConnect ? 'Connect' : 'Planned'}
      </button>
    </div>
  );
}
