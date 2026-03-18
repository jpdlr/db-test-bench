import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dashboard } from '../Dashboard';

const connect = vi.fn();
const disconnect = vi.fn();
const connectAll = vi.fn();
const disconnectAll = vi.fn();

vi.mock('../../hooks/useAdapters', () => ({
  useAdapters: () => ({
    adapters: [
      {
        id: 'sqlite',
        name: 'SQLite',
        type: 'relational',
        deployment: 'local',
        status: 'ready',
        description: 'SQLite adapter',
        connected: true,
        supportsSubscriptions: false,
      },
      {
        id: 'postgresql',
        name: 'PostgreSQL',
        type: 'relational',
        deployment: 'local',
        status: 'ready',
        description: 'PostgreSQL adapter',
        connected: false,
        supportsSubscriptions: false,
      },
    ],
    loading: false,
    error: null,
    connect,
    disconnect,
    connectAll,
    disconnectAll,
    refresh: vi.fn(),
  }),
}));

describe('Dashboard', () => {
  beforeEach(() => {
    connect.mockClear();
    disconnect.mockClear();
    connectAll.mockClear();
    disconnectAll.mockClear();
  });

  it('renders bulk connection actions', () => {
    render(<Dashboard />);

    expect(screen.getByText('Connect All Ready')).toBeInTheDocument();
    expect(screen.getByText('Disconnect All')).toBeInTheDocument();
  });

  it('calls connectAll from the dashboard action', async () => {
    const user = userEvent.setup();
    render(<Dashboard />);

    await user.click(screen.getByText('Connect All Ready'));

    expect(connectAll).toHaveBeenCalled();
  });
});
