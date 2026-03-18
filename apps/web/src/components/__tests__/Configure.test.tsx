import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Configure } from '../Configure';
import type { AdapterInfo } from '@db-test-bench/shared';

const mockAdapters: AdapterInfo[] = [
  {
    id: 'postgres',
    name: 'PostgreSQL',
    type: 'relational',
    deployment: 'local',
    status: 'ready',
    description: 'PostgreSQL adapter',
    connected: true,
    supportsSubscriptions: false,
  },
  {
    id: 'mongo',
    name: 'MongoDB',
    type: 'document',
    deployment: 'cloud',
    status: 'ready',
    description: 'MongoDB adapter',
    connected: true,
    supportsSubscriptions: false,
  },
  {
    id: 'redis',
    name: 'Redis',
    type: 'key-value',
    deployment: 'local',
    status: 'planned',
    description: 'Redis adapter',
    connected: false,
    supportsSubscriptions: false,
  },
];

vi.mock('../../hooks/useAdapters', () => ({
  useAdapters: () => ({
    adapters: mockAdapters,
    loading: false,
    error: null,
    connect: vi.fn(),
    disconnect: vi.fn(),
    refresh: vi.fn(),
  }),
}));

describe('Configure', () => {
  const onRunBenchmark = vi.fn();

  beforeEach(() => {
    onRunBenchmark.mockClear();
  });

  it('renders the page title', () => {
    render(<Configure onRunBenchmark={onRunBenchmark} running={false} />);
    expect(screen.getByText('Configure Benchmark')).toBeInTheDocument();
  });

  it('shows only connected adapters', () => {
    render(<Configure onRunBenchmark={onRunBenchmark} running={false} />);
    expect(screen.getByLabelText(/PostgreSQL/)).toBeInTheDocument();
    expect(screen.getByLabelText(/MongoDB/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Redis/)).toBeDisabled();
  });

  it('shows all benchmark operations', () => {
    render(<Configure onRunBenchmark={onRunBenchmark} running={false} />);
    expect(screen.getByLabelText('Single Insert')).toBeInTheDocument();
    expect(screen.getByLabelText('Full Scan')).toBeInTheDocument();
  });

  it('disables run button when nothing selected', () => {
    render(<Configure onRunBenchmark={onRunBenchmark} running={false} />);
    const runButton = screen.getByText('Run Benchmark');
    expect(runButton).toBeDisabled();
  });

  it('enables run button when adapter and operation selected', async () => {
    const user = userEvent.setup();
    render(<Configure onRunBenchmark={onRunBenchmark} running={false} />);

    await user.click(screen.getByLabelText(/PostgreSQL/));
    await user.click(screen.getByLabelText('Single Insert'));

    const runButton = screen.getByText('Run Benchmark');
    expect(runButton).not.toBeDisabled();
  });

  it('calls onRunBenchmark with correct config on submit', async () => {
    const user = userEvent.setup();
    render(<Configure onRunBenchmark={onRunBenchmark} running={false} />);

    await user.click(screen.getByLabelText(/PostgreSQL/));
    await user.click(screen.getByLabelText('Single Read'));
    await user.click(screen.getByText('Run Benchmark'));

    expect(onRunBenchmark).toHaveBeenCalledWith(
      expect.objectContaining({
        adapterIds: ['postgres'],
        operations: ['single-read'],
        rowCount: 1000,
        rowCounts: [1000],
        concurrency: 1,
        payloadSize: 'medium',
        iterations: 10,
      })
    );
  });

  it('shows Running text when running', () => {
    render(<Configure onRunBenchmark={onRunBenchmark} running={true} />);
    expect(screen.getByText('Running...')).toBeInTheDocument();
  });

  it('toggles select all operations', async () => {
    const user = userEvent.setup();
    render(<Configure onRunBenchmark={onRunBenchmark} running={false} />);

    await user.click(screen.getByText('Select All'));
    // All checkboxes should be checked
    const singleInsert = screen.getByLabelText('Single Insert') as HTMLInputElement;
    expect(singleInsert.checked).toBe(true);

    await user.click(screen.getByText('Deselect All'));
    expect(singleInsert.checked).toBe(false);
  });

  it('applies the full scale breaker template', async () => {
    const user = userEvent.setup();
    render(<Configure onRunBenchmark={onRunBenchmark} running={false} />);

    await user.click(screen.getByText('Full Scale Breaker'));
    await user.click(screen.getByLabelText(/PostgreSQL/));
    await user.click(screen.getByText('Run Full Scale Breaker'));

    expect(onRunBenchmark).toHaveBeenCalledWith(
      expect.objectContaining({
        rowCount: 1000,
        rowCounts: [1000, 10000, 100000, 1000000],
        templateId: 'full-scale-breaker',
      })
    );
  });

  it('disables subscription latency when selected adapters are not realtime-capable', async () => {
    const user = userEvent.setup();
    render(<Configure onRunBenchmark={onRunBenchmark} running={false} />);

    await user.click(screen.getByLabelText(/PostgreSQL/));

    expect(screen.getByLabelText('Subscription Latency')).toBeDisabled();
    expect(screen.getByText(/only available when at least one selected adapter supports realtime subscriptions/i)).toBeInTheDocument();
  });
});
