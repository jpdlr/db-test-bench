import { useEffect, useMemo, useState } from 'react';
import type {
  AdapterInfo,
  BenchmarkConfig,
  BenchmarkOperationType,
  BenchmarkTemplateId,
  PayloadSize,
} from '@db-test-bench/shared';
import { useAdapters } from '../hooks/useAdapters';

const ALL_OPERATIONS: { id: BenchmarkOperationType; label: string; group: 'crud' | 'throughput' | 'realtime' }[] = [
  { id: 'single-insert', label: 'Single Insert', group: 'crud' },
  { id: 'single-read', label: 'Single Read', group: 'crud' },
  { id: 'filtered-query', label: 'Filtered Query', group: 'crud' },
  { id: 'full-scan', label: 'Full Scan', group: 'throughput' },
  { id: 'update', label: 'Update', group: 'crud' },
  { id: 'delete', label: 'Delete', group: 'crud' },
  { id: 'concurrent-writes', label: 'Concurrent Writes', group: 'throughput' },
  { id: 'subscription-latency', label: 'Subscription Latency', group: 'realtime' },
];

const ROW_COUNT_OPTIONS = [1000, 10000, 100000, 1000000];
const CONCURRENCY_OPTIONS = [1, 5, 10, 25, 50];

const BENCHMARK_TEMPLATES: Array<{
  id: BenchmarkTemplateId;
  label: string;
  description: string;
  operations: BenchmarkOperationType[];
  rowCounts: number[];
  concurrency: number;
  payloadSize: PayloadSize;
  iterations: number;
}> = [
  {
    id: 'quick-smoke',
    label: 'Quick Smoke',
    description: 'Fast sanity run across the basics.',
    operations: ['single-insert', 'single-read', 'update', 'delete'],
    rowCounts: [1000],
    concurrency: 1,
    payloadSize: 'small',
    iterations: 5,
  },
  {
    id: 'crud-sweep',
    label: 'CRUD Sweep',
    description: 'Balanced CRUD and scan coverage for day-to-day comparisons.',
    operations: ['single-insert', 'single-read', 'filtered-query', 'full-scan', 'update', 'delete'],
    rowCounts: [10000],
    concurrency: 5,
    payloadSize: 'medium',
    iterations: 10,
  },
  {
    id: 'full-scale-breaker',
    label: 'Full Scale Breaker',
    description: 'Scale from 1K to 1M rows with steady sequential comparisons. Bulk insert is excluded to avoid late-run stalls.',
    operations: ['single-insert', 'single-read', 'filtered-query', 'full-scan', 'update', 'delete', 'concurrent-writes'],
    rowCounts: [1000, 10000, 100000, 1000000],
    concurrency: 10,
    payloadSize: 'medium',
    iterations: 6,
  },
  {
    id: 'realtime-probe',
    label: 'Realtime Probe',
    description: 'Focused run for subscription-capable adapters.',
    operations: ['single-insert', 'concurrent-writes', 'subscription-latency'],
    rowCounts: [1000],
    concurrency: 10,
    payloadSize: 'small',
    iterations: 8,
  },
];

interface ConfigureProps {
  onRunBenchmark: (config: BenchmarkConfig) => void;
  running: boolean;
}

function formatNumber(value: number): string {
  if (value >= 1000000) return `${value / 1000000}M`;
  if (value >= 1000) return `${value / 1000}K`;
  return `${value}`;
}

function isSelectableAdapter(adapter: AdapterInfo): boolean {
  return adapter.connected && adapter.status !== 'planned';
}

function groupAdapters(adapters: AdapterInfo[]): Record<'local' | 'cloud', AdapterInfo[]> {
  return {
    local: adapters.filter((adapter) => adapter.deployment === 'local'),
    cloud: adapters.filter((adapter) => adapter.deployment === 'cloud'),
  };
}

export function Configure({ onRunBenchmark, running }: ConfigureProps) {
  const { adapters } = useAdapters();
  const [selectedAdapters, setSelectedAdapters] = useState<string[]>([]);
  const [selectedOperations, setSelectedOperations] = useState<BenchmarkOperationType[]>([]);
  const [rowCounts, setRowCounts] = useState<number[]>([1000]);
  const [concurrency, setConcurrency] = useState(1);
  const [payloadSize, setPayloadSize] = useState<PayloadSize>('medium');
  const [iterations, setIterations] = useState(10);
  const [templateId, setTemplateId] = useState<BenchmarkTemplateId>('custom');

  const groupedAdapters = useMemo(() => groupAdapters(adapters), [adapters]);
  const runnableAdapters = useMemo(() => adapters.filter(isSelectableAdapter), [adapters]);
  const selectedAdapterDetails = useMemo(
    () => adapters.filter((adapter) => selectedAdapters.includes(adapter.id)),
    [adapters, selectedAdapters]
  );
  const anySelectedAdapterSupportsSubscriptions = selectedAdapterDetails.some((adapter) => adapter.supportsSubscriptions);

  const selectableAdapterIds = useMemo(
    () => new Set(runnableAdapters.map((adapter) => adapter.id)),
    [runnableAdapters]
  );

  const selectedTemplate = BENCHMARK_TEMPLATES.find((template) => template.id === templateId);

  useEffect(() => {
    if (selectedAdapters.length === 0) return;
    if (anySelectedAdapterSupportsSubscriptions) return;
    if (!selectedOperations.includes('subscription-latency')) return;

    setSelectedOperations((prev) => prev.filter((operation) => operation !== 'subscription-latency'));
  }, [anySelectedAdapterSupportsSubscriptions, selectedAdapters.length, selectedOperations]);

  const markCustom = () => {
    if (templateId !== 'custom') {
      setTemplateId('custom');
    }
  };

  const toggleAdapter = (id: string) => {
    if (!selectableAdapterIds.has(id)) return;
    setSelectedAdapters((prev) => (prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]));
  };

  const toggleOperation = (operation: BenchmarkOperationType) => {
    markCustom();
    setSelectedOperations((prev) =>
      prev.includes(operation) ? prev.filter((value) => value !== operation) : [...prev, operation]
    );
  };

  const toggleRowCount = (rowCount: number) => {
    markCustom();
    setRowCounts((prev) => {
      if (prev.includes(rowCount)) {
        return prev.length === 1 ? prev : prev.filter((value) => value !== rowCount);
      }

      return [...prev, rowCount].sort((a, b) => a - b);
    });
  };

  const selectAdapterScope = (scope: 'all' | 'local' | 'cloud') => {
    const pool = scope === 'all'
      ? runnableAdapters
      : groupedAdapters[scope].filter(isSelectableAdapter);
    setSelectedAdapters(pool.map((adapter) => adapter.id));
  };

  const selectAllOperations = () => {
    markCustom();
    if (selectedOperations.length === ALL_OPERATIONS.length) {
      setSelectedOperations([]);
      return;
    }

    setSelectedOperations(ALL_OPERATIONS.map((operation) => operation.id));
  };

  const applyTemplate = (nextTemplateId: BenchmarkTemplateId) => {
    if (nextTemplateId === 'custom') {
      setTemplateId('custom');
      return;
    }

    const template = BENCHMARK_TEMPLATES.find((entry) => entry.id === nextTemplateId);
    if (!template) return;

    setTemplateId(template.id);
    setSelectedOperations(template.operations);
    setRowCounts(template.rowCounts);
    setConcurrency(template.concurrency);
    setPayloadSize(template.payloadSize);
    setIterations(template.iterations);
  };

  const canRun = selectedAdapters.length > 0 && selectedOperations.length > 0 && rowCounts.length > 0 && !running;

  const handleRun = () => {
    if (!canRun) return;

    onRunBenchmark({
      adapterIds: selectedAdapters,
      operations: selectedOperations,
      rowCount: rowCounts[0],
      rowCounts,
      concurrency,
      payloadSize,
      iterations,
      templateId,
      templateLabel: selectedTemplate?.label ?? 'Custom',
    });
  };

  return (
    <div>
      <div className="page-header">
        <h2 className="page-header__title">Configure Benchmark</h2>
        <p className="page-header__subtitle">
          Build quick runs, grouped cloud/local selections, and full-scale breaker sweeps
        </p>
      </div>

      <div className="card" style={{ marginBottom: 'var(--space-5)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-4)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
          <div>
            <h3 className="section__title" style={{ marginBottom: 'var(--space-1)' }}>Quick Configure</h3>
            <p style={{ font: 'var(--font-body-sm)', color: 'var(--color-on-surface-muted)' }}>
              Templates pre-fill operations, row scales, iterations, and concurrency.
            </p>
          </div>
          <button className="btn btn--outline btn--sm" onClick={() => applyTemplate('custom')}>
            Custom
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-3)' }}>
          {BENCHMARK_TEMPLATES.map((template) => {
            const active = template.id === templateId;
            return (
              <button
                key={template.id}
                type="button"
                onClick={() => applyTemplate(template.id)}
                style={{
                  textAlign: 'left',
                  padding: 'var(--space-4)',
                  borderRadius: 'var(--radius-md)',
                  border: `1px solid ${active ? 'var(--color-primary)' : 'var(--color-outline)'}`,
                  background: active ? 'var(--color-primary-container)' : 'var(--color-surface)',
                  color: 'var(--color-on-surface)',
                  cursor: 'pointer',
                }}
              >
                <div style={{ font: 'var(--font-title-md)', marginBottom: 'var(--space-2)' }}>{template.label}</div>
                <div style={{ font: 'var(--font-body-sm)', color: 'var(--color-on-surface-variant)', marginBottom: 'var(--space-3)' }}>
                  {template.description}
                </div>
                <div style={{ font: 'var(--font-label-sm)', color: 'var(--color-on-surface-muted)' }}>
                  {template.rowCounts.map(formatNumber).join(' / ')} rows
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(320px, 0.9fr)', gap: 'var(--space-6)', alignItems: 'start' }}>
        <div style={{ display: 'grid', gap: 'var(--space-5)' }}>
          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
              <div>
                <h3 className="section__title" style={{ marginBottom: 'var(--space-1)' }}>Adapters</h3>
                <p style={{ font: 'var(--font-body-sm)', color: 'var(--color-on-surface-muted)' }}>
                  Only connected adapters that are implemented can be selected for runs.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                <button className="btn btn--outline btn--sm" onClick={() => selectAdapterScope('all')}>All Ready</button>
                <button className="btn btn--outline btn--sm" onClick={() => selectAdapterScope('local')}>Local</button>
                <button className="btn btn--outline btn--sm" onClick={() => selectAdapterScope('cloud')}>Cloud</button>
              </div>
            </div>

            {(['local', 'cloud'] as const).map((deployment) => (
              <div key={deployment} style={{ marginBottom: deployment === 'local' ? 'var(--space-4)' : 0 }}>
                <div style={{ font: 'var(--font-label-lg)', marginBottom: 'var(--space-2)', color: 'var(--color-on-surface)' }}>
                  {deployment === 'local' ? 'Local DBs' : 'Cloud DBs'}
                </div>
                <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
                  {groupedAdapters[deployment].map((adapter) => {
                    const selectable = isSelectableAdapter(adapter);
                    const checked = selectedAdapters.includes(adapter.id);
                    return (
                      <label
                        key={adapter.id}
                        htmlFor={`adapter-${adapter.id}`}
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'auto 1fr auto',
                          gap: 'var(--space-3)',
                          alignItems: 'start',
                          padding: 'var(--space-3)',
                          borderRadius: 'var(--radius-sm)',
                          border: `1px solid ${checked ? 'var(--color-primary)' : 'var(--color-outline)'}`,
                          background: checked ? 'var(--color-primary-container)' : 'transparent',
                          opacity: selectable ? 1 : 0.72,
                          cursor: selectable ? 'pointer' : 'not-allowed',
                        }}
                      >
                        <input
                          type="checkbox"
                          id={`adapter-${adapter.id}`}
                          checked={checked}
                          disabled={!selectable}
                          onChange={() => toggleAdapter(adapter.id)}
                        />
                        <span>
                          <span style={{ display: 'block', font: 'var(--font-label-lg)', color: 'var(--color-on-surface)' }}>
                            {adapter.name}
                          </span>
                          <span style={{ display: 'block', font: 'var(--font-body-sm)', color: 'var(--color-on-surface-variant)' }}>
                            {adapter.description}
                          </span>
                        </span>
                        <span style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          <span style={{ font: 'var(--font-label-sm)', color: 'var(--color-on-surface-muted)' }}>{adapter.type}</span>
                          <span style={{ font: 'var(--font-label-sm)', color: adapter.connected ? 'var(--color-success)' : 'var(--color-on-surface-muted)' }}>
                            {adapter.connected ? 'connected' : 'disconnected'}
                          </span>
                          <span style={{ font: 'var(--font-label-sm)', color: adapter.status === 'planned' ? 'var(--color-warning)' : 'var(--color-on-surface-muted)' }}>
                            {adapter.status}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--space-3)' }}>
              <h3 className="section__title" style={{ marginBottom: 0 }}>Operations</h3>
              <button className="btn btn--outline btn--sm" onClick={selectAllOperations}>
                {selectedOperations.length === ALL_OPERATIONS.length ? 'Deselect All' : 'Select All'}
              </button>
            </div>

            {(['crud', 'throughput', 'realtime'] as const).map((group) => (
              <div key={group} style={{ marginBottom: group === 'realtime' ? 0 : 'var(--space-4)' }}>
                <div style={{ font: 'var(--font-label-lg)', marginBottom: 'var(--space-2)', textTransform: 'capitalize' }}>{group}</div>
                {ALL_OPERATIONS.filter((operation) => operation.group === group).map((operation) => (
                  <div className="checkbox-item" key={operation.id}>
                    <input
                      type="checkbox"
                      id={`op-${operation.id}`}
                      checked={selectedOperations.includes(operation.id)}
                      disabled={
                        operation.id === 'subscription-latency' &&
                        selectedAdapters.length > 0 &&
                        !anySelectedAdapterSupportsSubscriptions
                      }
                      onChange={() => toggleOperation(operation.id)}
                    />
                    <label htmlFor={`op-${operation.id}`}>{operation.label}</label>
                  </div>
                ))}
              </div>
            ))}
            {selectedAdapters.length > 0 && !anySelectedAdapterSupportsSubscriptions && (
              <p style={{ font: 'var(--font-body-sm)', color: 'var(--color-on-surface-muted)', marginTop: 'var(--space-2)' }}>
                `Subscription Latency` is only available when at least one selected adapter supports realtime subscriptions.
              </p>
            )}
          </div>
        </div>

        <div style={{ display: 'grid', gap: 'var(--space-5)' }}>
          <div className="card">
            <h3 className="section__title">Run Parameters</h3>

            <div className="form-group">
              <label className="form-label">Row Sizes</label>
              <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', marginBottom: 'var(--space-3)' }}>
                <button className="btn btn--outline btn--sm" onClick={() => { markCustom(); setRowCounts([1000]); }}>Quick 1K</button>
                <button className="btn btn--outline btn--sm" onClick={() => { markCustom(); setRowCounts([1000, 10000, 100000, 1000000]); }}>Scale 1K to 1M</button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 'var(--space-2)' }}>
                {ROW_COUNT_OPTIONS.map((rowCount) => (
                  <label
                    key={rowCount}
                    htmlFor={`row-count-${rowCount}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 'var(--space-2)',
                      padding: 'var(--space-3)',
                      borderRadius: 'var(--radius-sm)',
                      border: `1px solid ${rowCounts.includes(rowCount) ? 'var(--color-primary)' : 'var(--color-outline)'}`,
                    }}
                  >
                    <input
                      type="checkbox"
                      id={`row-count-${rowCount}`}
                      checked={rowCounts.includes(rowCount)}
                      onChange={() => toggleRowCount(rowCount)}
                    />
                    <span>{rowCount.toLocaleString()} rows</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="concurrency">Concurrency</label>
              <select
                className="form-select"
                id="concurrency"
                value={concurrency}
                onChange={(event) => {
                  markCustom();
                  setConcurrency(Number(event.target.value));
                }}
              >
                {CONCURRENCY_OPTIONS.map((option) => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label className="form-label">Payload Size</label>
              <div className="radio-group">
                {(['small', 'medium', 'large'] as PayloadSize[]).map((size) => (
                  <div className="radio-item" key={size}>
                    <input
                      type="radio"
                      id={`payload-${size}`}
                      name="payload-size"
                      value={size}
                      checked={payloadSize === size}
                      onChange={() => {
                        markCustom();
                        setPayloadSize(size);
                      }}
                    />
                    <label htmlFor={`payload-${size}`}>
                      {size.charAt(0).toUpperCase() + size.slice(1)}
                    </label>
                  </div>
                ))}
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="iterations">Iterations</label>
              <input
                className="form-input"
                id="iterations"
                type="number"
                min={1}
                max={1000}
                value={iterations}
                onChange={(event) => {
                  markCustom();
                  setIterations(Math.max(1, parseInt(event.target.value, 10) || 1));
                }}
              />
            </div>
          </div>

          <div className="card">
            <h3 className="section__title">Run Summary</h3>
            <div style={{ display: 'grid', gap: 'var(--space-2)', font: 'var(--font-body-sm)', color: 'var(--color-on-surface-variant)' }}>
              <div>Template: <strong>{selectedTemplate?.label ?? 'Custom'}</strong></div>
              <div>Adapters selected: <strong>{selectedAdapters.length}</strong></div>
              <div>Operations selected: <strong>{selectedOperations.length}</strong></div>
              <div>Row sizes: <strong>{rowCounts.map((value) => value.toLocaleString()).join(', ')}</strong></div>
              <div>Concurrency: <strong>{concurrency}</strong></div>
              <div>Iterations: <strong>{iterations}</strong></div>
            </div>

            <button
              className="btn btn--primary btn--lg"
              onClick={handleRun}
              disabled={!canRun}
              style={{ width: '100%', marginTop: 'var(--space-4)' }}
            >
              {running ? 'Running...' : selectedTemplate?.label === 'Full Scale Breaker' ? 'Run Full Scale Breaker' : 'Run Benchmark'}
            </button>

            {!canRun && !running && (
              <p style={{ font: 'var(--font-body-sm)', color: 'var(--color-on-surface-muted)', marginTop: 'var(--space-2)', textAlign: 'center' }}>
                Select runnable adapters, operations, and at least one row size.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
