import { useHistory } from '../hooks/useHistory';
import { StatusBadge } from './StatusBadge';
import { EmptyState } from './EmptyState';

function formatRowCount(rowCount: number): string {
  if (rowCount >= 1000000) return `${rowCount / 1000000}M`;
  if (rowCount >= 1000) return `${rowCount / 1000}K`;
  return `${rowCount}`;
}

interface HistoryProps {
  onSelectRun: (runId: string) => void;
}

export function History({ onSelectRun }: HistoryProps) {
  const { runs, loading, error, refresh } = useHistory();

  return (
    <div>
      <div className="page-header" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <div>
          <h2 className="page-header__title">History</h2>
          <p className="page-header__subtitle">Past benchmark runs</p>
        </div>
        <button className="btn btn--outline btn--sm" onClick={refresh}>
          Refresh
        </button>
      </div>

      {error && <div className="error-message">{error}</div>}

      {loading ? (
        <div className="loading">Loading history...</div>
      ) : runs.length === 0 ? (
        <EmptyState
          title="No benchmark runs yet"
          description="Configure and run a benchmark to see results here."
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {runs.map((run) => (
            <button
              key={run.id}
              className="card"
              onClick={() => onSelectRun(run.id)}
              style={{
                textAlign: 'left',
                cursor: 'pointer',
                border: '1px solid var(--color-outline-variant)',
                width: '100%',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--space-2)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
                  <span style={{ font: 'var(--font-title-md)', fontFamily: 'monospace' }}>
                    {run.id.slice(0, 8)}
                  </span>
                  <StatusBadge
                    variant={
                      run.status === 'running'
                        ? 'running'
                        : run.status === 'completed'
                          ? 'completed'
                          : run.status === 'failed'
                            ? 'failed'
                            : 'pending'
                    }
                  />
                </div>
                <span style={{ font: 'var(--font-body-sm)', color: 'var(--color-on-surface-muted)' }}>
                  {new Date(run.startedAt).toLocaleString()}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 'var(--space-4)', font: 'var(--font-body-sm)', color: 'var(--color-on-surface-variant)' }}>
                <span>
                  Adapters: {run.config.adapterIds.join(', ')}
                </span>
                <span>
                  {run.config.operations.length} operations
                </span>
                <span>
                  {(run.config.rowCounts ?? [run.config.rowCount]).map(formatRowCount).join(' / ')} rows
                </span>
                <span>
                  {run.config.iterations} iterations
                </span>
                <span>
                  {run.config.templateLabel ?? 'Custom'}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
