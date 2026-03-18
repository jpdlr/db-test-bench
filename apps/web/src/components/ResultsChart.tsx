import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import type { OperationResult } from '@db-test-bench/shared';

const ADAPTER_COLORS = [
  '#2563eb',
  '#dc2626',
  '#16a34a',
  '#d97706',
  '#7c3aed',
  '#0891b2',
  '#be185d',
  '#65a30d',
];

interface ResultsChartProps {
  results: OperationResult[];
  title: string;
  metric: 'median' | 'p95' | 'p99' | 'opsPerSec';
}

function formatOperationName(op: string): string {
  return op
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function formatRowCount(rowCount: number): string {
  if (rowCount >= 1000000) return `${rowCount / 1000000}M`;
  if (rowCount >= 1000) return `${rowCount / 1000}K`;
  return `${rowCount}`;
}

interface TooltipPayloadEntry {
  name: string;
  value: number;
  color: string;
  dataKey: string;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string;
  metric: string;
}

function CustomTooltip({ active, payload, label, metric }: CustomTooltipProps) {
  if (!active || !payload?.length) return null;

  const unit = metric === 'opsPerSec' ? ' ops/s' : ' ms';

  return (
    <div
      style={{
        background: 'var(--color-surface)',
        border: '1px solid var(--color-outline)',
        borderRadius: 'var(--radius-sm)',
        padding: 'var(--space-3)',
        boxShadow: 'var(--elevation-2)',
      }}
    >
      <p style={{ font: 'var(--font-label-lg)', marginBottom: 'var(--space-2)' }}>
        {label}
      </p>
      {payload.map((entry) => (
        <p
          key={entry.name}
          style={{
            font: 'var(--font-body-sm)',
            color: entry.color,
            marginBottom: 2,
          }}
        >
          {entry.name}: {typeof entry.value === 'number' ? entry.value.toFixed(2) : entry.value}{unit}
        </p>
      ))}
    </div>
  );
}

export function ResultsChart({ results, title, metric }: ResultsChartProps) {
  if (results.length === 0) return null;

  const adapterIds = [...new Set(results.map((r) => r.adapterId))];

  const groupedResults = new Map<string, Record<string, string | number>>();

  for (const result of results) {
    const key = `${result.operation}:${result.rowCount}`;
    if (!groupedResults.has(key)) {
      groupedResults.set(key, {
        operation: `${formatOperationName(result.operation)} · ${formatRowCount(result.rowCount)}`,
      });
    }

    groupedResults.get(key)![result.adapterId] = result.stats[metric];
  }

  const chartData = Array.from(groupedResults.values());

  const metricLabel =
    metric === 'opsPerSec'
      ? 'Operations/sec'
      : metric === 'median'
        ? 'Median Latency (ms)'
        : metric === 'p95'
          ? 'P95 Latency (ms)'
          : 'P99 Latency (ms)';

  return (
    <div className="chart-container">
      <h4 className="chart-container__title">{title}</h4>
      <ResponsiveContainer width="100%" height={320}>
        <BarChart data={chartData} margin={{ top: 4, right: 20, left: 0, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--color-outline-variant)" />
          <XAxis
            dataKey="operation"
            tick={{ fontSize: 11, fill: 'var(--color-on-surface-variant)' }}
            tickLine={false}
            axisLine={{ stroke: 'var(--color-outline-variant)' }}
          />
          <YAxis
            tick={{ fontSize: 11, fill: 'var(--color-on-surface-variant)' }}
            tickLine={false}
            axisLine={{ stroke: 'var(--color-outline-variant)' }}
            label={{
              value: metricLabel,
              angle: -90,
              position: 'insideLeft',
              style: { fontSize: 11, fill: 'var(--color-on-surface-muted)' },
            }}
          />
          <Tooltip content={<CustomTooltip metric={metric} />} />
          <Legend
            wrapperStyle={{ fontSize: 12, color: 'var(--color-on-surface-variant)' }}
          />
          {adapterIds.map((id, i) => (
            <Bar
              key={id}
              dataKey={id}
              fill={ADAPTER_COLORS[i % ADAPTER_COLORS.length]}
              radius={[3, 3, 0, 0]}
              maxBarSize={48}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
