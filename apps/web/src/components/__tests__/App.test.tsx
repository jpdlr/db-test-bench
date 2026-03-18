import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve([]),
  }));
});

describe('App', () => {
  it('renders the app bar with title', () => {
    render(<App />);
    expect(screen.getByText('DB Test Bench')).toBeInTheDocument();
  });

  it('renders navigation tabs', () => {
    render(<App />);
    const nav = screen.getByRole('navigation');
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Configure' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Results' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'History' })).toBeInTheDocument();
  });

  it('shows dashboard by default', () => {
    render(<App />);
    const dashboardTab = screen.getByRole('button', { name: 'Dashboard' });
    expect(dashboardTab).toHaveClass('nav-tab--active');
  });

  it('switches tabs on click', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Configure' }));
    expect(screen.getByText('Configure Benchmark')).toBeInTheDocument();
  });
});
