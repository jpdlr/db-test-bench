import { useState, useCallback } from 'react';
import { Dashboard } from './Dashboard';
import { Configure } from './Configure';
import { Results } from './Results';
import { History } from './History';
import { ThemeToggle } from './ThemeToggle';
import { useBenchmark } from '../hooks/useBenchmark';
import { useHistory } from '../hooks/useHistory';
import type { BenchmarkConfig } from '@db-test-bench/shared';
import './App.css';

type Tab = 'dashboard' | 'configure' | 'results' | 'history';

const TABS: { id: Tab; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'configure', label: 'Configure' },
  { id: 'results', label: 'Results' },
  { id: 'history', label: 'History' },
];

export function App() {
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');
  const { currentRun, progress, loading, error, startRun, clearRun } = useBenchmark();
  const { getRun } = useHistory();

  const handleRunBenchmark = useCallback(
    async (config: BenchmarkConfig) => {
      setActiveTab('results');
      setViewedRun(null);
      await startRun(config);
    },
    [startRun]
  );

  const handleSelectHistoryRun = useCallback(
    async (runId: string) => {
      try {
        const run = await getRun(runId);
        clearRun();
        // We use a small trick: set the run via startRun-like flow
        // Instead, we directly navigate and let Results show the fetched run
        // For simplicity, we store a "viewed" run
        setViewedRun(run);
        setActiveTab('results');
      } catch {
        // Failed to load run
      }
    },
    [getRun, clearRun]
  );

  const [viewedRun, setViewedRun] = useState<import('@db-test-bench/shared').BenchmarkRun | null>(null);

  // The displayed run is either the current live run or a viewed historical run
  const displayedRun = currentRun ?? viewedRun;

  return (
    <div className="app">
      <header className="app-bar">
        <div className="app-bar__title">
          <svg className="app-bar__title-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <ellipse cx="12" cy="5" rx="9" ry="3" />
            <path d="M3 5v14c0 1.66 4.03 3 9 3s9-1.34 9-3V5" />
            <path d="M3 12c0 1.66 4.03 3 9 3s9-1.34 9-3" />
          </svg>
          DB Test Bench
        </div>
        <div className="app-bar__actions">
          <ThemeToggle />
        </div>
      </header>

      <nav className="nav-tabs">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            className={`nav-tab ${activeTab === tab.id ? 'nav-tab--active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
            {tab.id === 'results' && currentRun?.status === 'running' && (
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  backgroundColor: 'var(--color-primary)',
                  display: 'inline-block',
                  marginLeft: 6,
                  animation: 'pulse 1.5s infinite',
                }}
              />
            )}
          </button>
        ))}
      </nav>

      <main className="main-content">
        {error && <div className="error-message" style={{ marginBottom: 'var(--space-4)' }}>{error}</div>}

        {activeTab === 'dashboard' && <Dashboard />}
        {activeTab === 'configure' && (
          <Configure onRunBenchmark={handleRunBenchmark} running={loading} />
        )}
        {activeTab === 'results' && (
          <Results run={displayedRun} progress={progress} />
        )}
        {activeTab === 'history' && (
          <History onSelectRun={handleSelectHistoryRun} />
        )}
      </main>

      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.3; }
        }
      `}</style>
    </div>
  );
}
