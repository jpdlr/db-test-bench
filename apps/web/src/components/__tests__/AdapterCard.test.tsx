import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AdapterCard } from '../AdapterCard';
import type { AdapterInfo } from '@db-test-bench/shared';

const connectedAdapter: AdapterInfo = {
  id: 'postgres',
  name: 'PostgreSQL',
  type: 'relational',
  deployment: 'local',
  status: 'ready',
  description: 'PostgreSQL relational database adapter',
  connected: true,
  supportsSubscriptions: false,
};

const disconnectedAdapter: AdapterInfo = {
  ...connectedAdapter,
  id: 'firebase',
  name: 'Firebase',
  type: 'realtime',
  description: 'Firebase Realtime Database adapter',
  connected: false,
  supportsSubscriptions: true,
};

const longDescriptionAdapter: AdapterInfo = {
  ...connectedAdapter,
  id: 'mysql',
  name: 'MySQL',
  connected: false,
  description: 'Direct MySQL via mysql2. Uses MYSQL_URL or MYSQL_HOST/MYSQL_PORT/MYSQL_USER/MYSQL_PASSWORD/MYSQL_DATABASE, or auto-starts a disposable local MySQL instance when local binaries are available.',
};

describe('AdapterCard', () => {
  it('renders adapter name and description', () => {
    render(
      <AdapterCard adapter={connectedAdapter} onConnect={vi.fn()} onDisconnect={vi.fn()} />
    );
    expect(screen.getByText('PostgreSQL')).toBeInTheDocument();
    expect(screen.getByText('PostgreSQL relational database adapter')).toBeInTheDocument();
  });

  it('shows connected status badge when connected', () => {
    render(
      <AdapterCard adapter={connectedAdapter} onConnect={vi.fn()} onDisconnect={vi.fn()} />
    );
    expect(screen.getByTestId('badge-connected')).toBeInTheDocument();
  });

  it('shows disconnected status badge when not connected', () => {
    render(
      <AdapterCard adapter={disconnectedAdapter} onConnect={vi.fn()} onDisconnect={vi.fn()} />
    );
    expect(screen.getByTestId('badge-disconnected')).toBeInTheDocument();
  });

  it('shows Disconnect button when connected', () => {
    render(
      <AdapterCard adapter={connectedAdapter} onConnect={vi.fn()} onDisconnect={vi.fn()} />
    );
    expect(screen.getByText('Disconnect')).toBeInTheDocument();
  });

  it('shows Connect button when disconnected', () => {
    render(
      <AdapterCard adapter={disconnectedAdapter} onConnect={vi.fn()} onDisconnect={vi.fn()} />
    );
    expect(screen.getByText('Connect')).toBeInTheDocument();
  });

  it('calls onConnect when Connect button is clicked', async () => {
    const onConnect = vi.fn();
    const user = userEvent.setup();
    render(
      <AdapterCard adapter={disconnectedAdapter} onConnect={onConnect} onDisconnect={vi.fn()} />
    );
    await user.click(screen.getByText('Connect'));
    expect(onConnect).toHaveBeenCalledWith('firebase');
  });

  it('calls onDisconnect when Disconnect button is clicked', async () => {
    const onDisconnect = vi.fn();
    const user = userEvent.setup();
    render(
      <AdapterCard adapter={connectedAdapter} onConnect={vi.fn()} onDisconnect={onDisconnect} />
    );
    await user.click(screen.getByText('Disconnect'));
    expect(onDisconnect).toHaveBeenCalledWith('postgres');
  });

  it('shows type badge', () => {
    render(
      <AdapterCard adapter={connectedAdapter} onConnect={vi.fn()} onDisconnect={vi.fn()} />
    );
    expect(screen.getByText('relational')).toBeInTheDocument();
    expect(screen.getByText('local')).toBeInTheDocument();
  });

  it('shows subscription support note for realtime adapters', () => {
    render(
      <AdapterCard adapter={disconnectedAdapter} onConnect={vi.fn()} onDisconnect={vi.fn()} />
    );
    expect(screen.getByText('Supports real-time subscriptions')).toBeInTheDocument();
  });

  it('applies wrapping classes for long descriptions', () => {
    render(
      <AdapterCard adapter={longDescriptionAdapter} onConnect={vi.fn()} onDisconnect={vi.fn()} />
    );

    expect(screen.getByTestId('adapter-card-mysql')).toHaveClass('adapter-card');
    expect(screen.getByText(longDescriptionAdapter.description)).toHaveClass('adapter-card__description');
  });
});
