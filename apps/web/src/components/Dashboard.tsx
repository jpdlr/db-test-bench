import { useAdapters } from '../hooks/useAdapters';
import { AdapterCard } from './AdapterCard';
import { EmptyState } from './EmptyState';

export function Dashboard() {
  const { adapters, loading, error, connect, disconnect, connectAll, disconnectAll } = useAdapters();

  const handleConnect = async (id: string) => {
    try {
      await connect(id);
    } catch {
      // Hook state already captures the error for display.
    }
  };

  const handleDisconnect = async (id: string) => {
    try {
      await disconnect(id);
    } catch {
      // Hook state already captures the error for display.
    }
  };

  const handleConnectAll = async () => {
    try {
      await connectAll();
    } catch {
      // Hook state already captures the error for display.
    }
  };

  const handleDisconnectAll = async () => {
    try {
      await disconnectAll();
    } catch {
      // Hook state already captures the error for display.
    }
  };

  return (
    <div>
      <div className="page-header" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
        <div>
          <h2 className="page-header__title">Dashboard</h2>
          <p className="page-header__subtitle">
            Manage database adapters and monitor connections
          </p>
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <button className="btn btn--outline btn--sm" onClick={handleConnectAll}>
            Connect All Ready
          </button>
          <button className="btn btn--outline btn--sm" onClick={handleDisconnectAll}>
            Disconnect All
          </button>
        </div>
      </div>

      {error && <div className="error-message">{error}</div>}

      {loading ? (
        <div className="loading">Loading adapters...</div>
      ) : adapters.length === 0 ? (
        <EmptyState
          title="No adapters available"
          description="Start the server to see available database adapters."
        />
      ) : (
        <>
          <div style={{ font: 'var(--font-label-md)', color: 'var(--color-on-surface-muted)', marginBottom: 'var(--space-4)' }}>
            {adapters.filter((a) => a.connected).length} of {adapters.length} connected
          </div>
          <div className="card-grid">
            {adapters.map((adapter) => (
              <AdapterCard
                key={adapter.id}
                adapter={adapter}
                onConnect={handleConnect}
                onDisconnect={handleDisconnect}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
