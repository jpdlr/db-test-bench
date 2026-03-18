import React, { useMemo } from 'react';
import type { BenchmarkRun, BenchmarkProgressEvent, OperationResult, BenchmarkOperationType } from '@db-test-bench/shared';
import { ResultsChart } from './ResultsChart';
import { EmptyState } from './EmptyState';
import { StatusBadge } from './StatusBadge';

interface ResultsProps {
  run: BenchmarkRun | null;
  progress: BenchmarkProgressEvent | null;
}

function formatOperationName(op: string): string {
  return op
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms.toFixed(0)}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  const mins = Math.floor(ms / 60000);
  const secs = Math.round((ms % 60000) / 1000);
  return `${mins}m ${secs}s`;
}

function formatRowCount(rowCount: number): string {
  if (rowCount >= 1000000) return `${rowCount / 1000000}M rows`;
  if (rowCount >= 1000) return `${rowCount / 1000}K rows`;
  return `${rowCount} rows`;
}

function exportResults(run: BenchmarkRun) {
  const blob = new Blob([JSON.stringify(run, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `benchmark-${run.id.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

// ── Progress Tracker ──

interface ProgressTrackerProps {
  run: BenchmarkRun;
  progress: BenchmarkProgressEvent | null;
}

function ProgressTracker({ run, progress }: ProgressTrackerProps) {
  const { adapterIds, operations, rowCounts } = run.config;
  const totalSteps = adapterIds.length * operations.length * (rowCounts?.length ?? 1);
  const completedSteps = run.results.length;
  const overallPercent = progress ? Math.round(progress.progress * 100) : Math.round((completedSteps / totalSteps) * 100);

  const elapsed = Date.now() - new Date(run.startedAt).getTime();
  const estimatedTotal = overallPercent > 5 ? (elapsed / overallPercent) * 100 : 0;
  const estimatedRemaining = Math.max(0, estimatedTotal - elapsed);

  return (
    <div className="card" style={{ marginBottom: 'var(--space-5)' }}>
      {/* Overall progress */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
          <span className="progress-spinner" />
          <span style={{ font: 'var(--font-title-md)' }}>Running Benchmark</span>
        </div>
        <div style={{ font: 'var(--font-label-lg)', color: 'var(--color-primary)' }}>
          {overallPercent}%
        </div>
      </div>

      <div className="progress-bar" style={{ marginBottom: 'var(--space-3)', height: 8 }}>
        <div className="progress-bar__fill" style={{ width: `${overallPercent}%`, transition: 'width 0.3s ease' }} />
      </div>

      {/* Stats row */}
      <div style={{ display: 'flex', gap: 'var(--space-6)', font: 'var(--font-body-sm)', color: 'var(--color-on-surface-muted)', marginBottom: 'var(--space-4)' }}>
        <span>{completedSteps} / {totalSteps} operations complete</span>
        <span>Elapsed: {formatDuration(elapsed)}</span>
        {estimatedRemaining > 0 && <span>~{formatDuration(estimatedRemaining)} remaining</span>}
      </div>

      {/* Current operation */}
      {progress && progress.adapterId && (
        <div style={{
          padding: 'var(--space-3)',
          background: 'var(--color-surface-variant)',
          borderRadius: 'var(--radius-sm)',
          font: 'var(--font-label-md)',
          marginBottom: 'var(--space-4)',
        }}>
          Now running: <strong>{progress.adapterId}</strong> &rarr; {formatOperationName(progress.operation)}
        </div>
      )}

      {/* Per-adapter progress grid */}
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(adapterIds.length, 4)}, 1fr)`, gap: 'var(--space-3)' }}>
        {adapterIds.map((adapterId) => {
          const adapterResults = run.results.filter(r => r.adapterId === adapterId);
          const adapterTotal = operations.length * (rowCounts?.length ?? 1);
          const adapterDone = adapterResults.length;
          const isActive = progress?.adapterId === adapterId;
          const isDone = adapterDone === adapterTotal;

          return (
            <div
              key={adapterId}
              style={{
                padding: 'var(--space-3)',
                borderRadius: 'var(--radius-sm)',
                border: `1px solid ${isActive ? 'var(--color-primary)' : 'var(--color-outline)'}`,
                background: isDone ? 'var(--color-primary-container)' : isActive ? 'var(--color-surface-variant)' : 'transparent',
              }}
            >
              <div style={{ font: 'var(--font-label-md)', marginBottom: 'var(--space-1)', display: 'flex', justifyContent: 'space-between' }}>
                <span>{adapterId}</span>
                <span style={{ color: isDone ? 'var(--color-success)' : 'var(--color-on-surface-muted)' }}>
                  {adapterDone}/{adapterTotal}
                </span>
              </div>
              <div className="progress-bar" style={{ height: 4 }}>
                <div
                  className="progress-bar__fill"
                  style={{
                    width: `${(adapterDone / adapterTotal) * 100}%`,
                    transition: 'width 0.3s ease',
                    background: isDone ? 'var(--color-success)' : undefined,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Live results log */}
      {run.results.length > 0 && (
        <div style={{ marginTop: 'var(--space-4)' }}>
          <div style={{ font: 'var(--font-label-md)', marginBottom: 'var(--space-2)' }}>Completed Operations</div>
          <div style={{
            maxHeight: 200,
            overflow: 'auto',
            font: 'var(--font-body-sm)',
            background: 'var(--color-surface-variant)',
            borderRadius: 'var(--radius-sm)',
            padding: 'var(--space-2)',
          }}>
            {run.results.map((result, i) => (
              <div
                key={`${result.adapterId}-${result.operation}-${result.rowCount}`}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: 'var(--space-1) var(--space-2)',
                  borderBottom: i < run.results.length - 1 ? '1px solid var(--color-outline)' : 'none',
                  color: result.error ? 'var(--color-error)' : 'var(--color-on-surface)',
                }}
              >
                <span>
                  <strong>{result.adapterId}</strong> &middot; {formatOperationName(result.operation)} &middot; {formatRowCount(result.rowCount)}
                </span>
                {result.error ? (
                  <span style={{ color: 'var(--color-error)' }}>Error</span>
                ) : (
                  <span style={{ color: 'var(--color-on-surface-muted)' }}>
                    {result.stats.median.toFixed(2)}ms median &middot; {result.stats.opsPerSec.toFixed(0)} ops/s
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Comparison Table ──

function ComparisonTable({ results }: { results: OperationResult[] }) {
  const operations = [...new Set(results.map((r) => `${r.operation}:${r.rowCount}`))];
  const adapterIds = [...new Set(results.map((r) => r.adapterId))];

  return (
    <div className="table-wrapper">
      <table className="table">
        <thead>
          <tr>
            <th>Operation</th>
            {adapterIds.map((id) => (
              <th key={id} colSpan={3} style={{ textAlign: 'center' }}>
                {id}
              </th>
            ))}
          </tr>
          <tr>
            <th />
            {adapterIds.map((id) => (
              <React.Fragment key={id}>
                <th style={{ font: 'var(--font-label-sm)' }}>Median</th>
                <th style={{ font: 'var(--font-label-sm)' }}>P95</th>
                <th style={{ font: 'var(--font-label-sm)' }}>Ops/s</th>
              </React.Fragment>
            ))}
          </tr>
        </thead>
        <tbody>
          {operations.map((operationKey) => {
            const [operation, rowCountValue] = operationKey.split(':');
            const rowCount = Number(rowCountValue);
            // Find the best (lowest median) for highlighting
            const opResults = adapterIds.map((id) =>
              results.find((r) => r.operation === operation && r.rowCount === rowCount && r.adapterId === id)
            );
            const validMedians = opResults.filter(r => r && !r.error).map(r => r!.stats.median);
            const bestMedian = validMedians.length > 0 ? Math.min(...validMedians) : -1;

            return (
              <tr key={operationKey}>
                <td style={{ font: 'var(--font-label-lg)' }}>
                  {formatOperationName(operation)}<br />
                  <span style={{ font: 'var(--font-body-sm)', color: 'var(--color-on-surface-muted)' }}>
                    {formatRowCount(rowCount)}
                  </span>
                </td>
                {adapterIds.map((adapterId) => {
                  const result = results.find(
                    (r) => r.operation === operation && r.rowCount === rowCount && r.adapterId === adapterId
                  );
                  if (!result || result.error) {
                    return (
                      <React.Fragment key={adapterId}>
                        <td colSpan={3} style={{ color: 'var(--color-error)', font: 'var(--font-body-sm)' }}>
                          {result?.error ?? 'N/A'}
                        </td>
                      </React.Fragment>
                    );
                  }
                  const isBest = result.stats.median === bestMedian && validMedians.length > 1;
                  return (
                    <React.Fragment key={adapterId}>
                      <td style={isBest ? { color: 'var(--color-success)', fontWeight: 600 } : undefined}>
                        {result.stats.median.toFixed(2)} ms
                      </td>
                      <td>{result.stats.p95.toFixed(2)} ms</td>
                      <td style={isBest ? { color: 'var(--color-success)', fontWeight: 600 } : undefined}>
                        {result.stats.opsPerSec.toFixed(0)}
                      </td>
                    </React.Fragment>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ── Main Results Component ──

export function Results({ run, progress }: ResultsProps) {
  if (!run) {
    return (
      <div>
        <div className="page-header">
          <h2 className="page-header__title">Results</h2>
          <p className="page-header__subtitle">View benchmark results</p>
        </div>
        <EmptyState
          title="No results yet"
          description="Run a benchmark from the Configure tab to see results here."
        />
      </div>
    );
  }

  const completedResults = useMemo(() => run.results.filter(r => !r.error), [run.results]);
  const hasResults = completedResults.length > 0;
  const adapterIds = [...new Set(run.results.map((r) => r.adapterId))];
  const isRunning = run.status === 'running' || run.status === 'pending';

  const duration = run.completedAt
    ? new Date(run.completedAt).getTime() - new Date(run.startedAt).getTime()
    : Date.now() - new Date(run.startedAt).getTime();

  return (
    <div>
      <div className="page-header" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <div>
          <h2 className="page-header__title" style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
            Results
            <StatusBadge variant={run.status === 'running' ? 'running' : run.status === 'completed' ? 'completed' : run.status === 'failed' ? 'failed' : 'pending'} />
          </h2>
          <p className="page-header__subtitle">
            Run {run.id.slice(0, 8)} &mdash; {new Date(run.startedAt).toLocaleString()}
            {run.status === 'completed' && ` &mdash; ${formatDuration(duration)}`}
          </p>
          <p style={{ font: 'var(--font-body-sm)', color: 'var(--color-on-surface-muted)' }}>
            {run.config.templateLabel ?? 'Custom'} &middot; {(run.config.rowCounts ?? [run.config.rowCount]).map(formatRowCount).join(', ')}
          </p>
        </div>
        {run.status === 'completed' && (
          <button className="btn btn--outline" onClick={() => exportResults(run)}>
            Export JSON
          </button>
        )}
      </div>

      {/* Live Progress Tracker */}
      {isRunning && <ProgressTracker run={run} progress={progress} />}

      {/* Stats cards */}
      {hasResults && (
        <div className="section">
          <h3 className="section__title">Performance Overview</h3>
          <div className="stats-grid">
            {adapterIds.map((adapterId) => {
              const adapterResults = completedResults.filter(
                (r) => r.adapterId === adapterId
              );
              if (adapterResults.length === 0) return null;
              const avgOps =
                adapterResults.reduce((sum, r) => sum + r.stats.opsPerSec, 0) /
                adapterResults.length;
              const avgLatency =
                adapterResults.reduce((sum, r) => sum + r.stats.median, 0) /
                adapterResults.length;
              return (
                <div className="stat-card" key={adapterId}>
                  <div style={{ font: 'var(--font-title-md)', color: 'var(--color-on-surface)', marginBottom: 'var(--space-3)' }}>
                    {adapterId}
                  </div>
                  <div className="stat-card__value">{avgOps.toFixed(0)}</div>
                  <div className="stat-card__label">avg ops/sec</div>
                  <div style={{ font: 'var(--font-body-sm)', color: 'var(--color-on-surface-muted)', marginTop: 'var(--space-2)' }}>
                    {avgLatency.toFixed(2)} ms avg latency
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Charts */}
      {hasResults && (
        <div className="section">
          <h3 className="section__title">Latency Comparison</h3>
          <ResultsChart results={completedResults} title="Median Latency by Operation" metric="median" />
          <ResultsChart results={completedResults} title="P95 Latency by Operation" metric="p95" />
          <ResultsChart results={completedResults} title="P99 Latency by Operation" metric="p99" />
        </div>
      )}

      {/* Throughput chart */}
      {hasResults && (
        <div className="section">
          <h3 className="section__title">Throughput</h3>
          <ResultsChart results={completedResults} title="Operations per Second" metric="opsPerSec" />
        </div>
      )}

      {/* Comparison table */}
      {hasResults && (
        <div className="section">
          <h3 className="section__title">Detailed Comparison</h3>
          <ComparisonTable results={run.results} />
        </div>
      )}
    </div>
  );
}
