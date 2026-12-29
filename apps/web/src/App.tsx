import React, { useEffect, useRef, useState } from 'react';
import {
  HotelComparisonResult,
  SimulationMode,
  validateSearchRequest,
  WorkflowProgress,
} from '@hotel-rate/shared';
import {
  cancelHotelSearch,
  fetchApiHealth,
  fetchWorkflowStatus,
  generateWorkflowId,
  searchHotels,
} from './api';
import { DemoPresets } from './components/DemoPresets';
import { MobileDrawer } from './components/MobileDrawer';
import { ResultsSkeleton } from './components/ResultsSkeleton';
import { PriceDisplayMode, ResultsView } from './components/ResultsView';
import { SearchForm } from './components/SearchForm';
import { StatusBanner } from './components/StatusBanner';
import { WorkflowProgressCard } from './components/WorkflowProgress';

function addDaysISO(days: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function App() {
  const [city, setCity] = useState('Mumbai');
  const [checkIn, setCheckIn] = useState(() => addDaysISO(7));
  const [checkOut, setCheckOut] = useState(() => addDaysISO(9));
  const [simulationMode, setSimulationMode] = useState<SimulationMode>('normal');
  const [priceMode, setPriceMode] = useState<PriceDisplayMode>('inr');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);

  const [activeWorkflowId, setActiveWorkflowId] = useState<string | null>(null);
  const [liveProgress, setLiveProgress] = useState<WorkflowProgress | null>(null);
  const [result, setResult] = useState<HotelComparisonResult | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  const [healthState, setHealthState] = useState<'checking' | 'connected' | 'offline'>('checking');

  const abortRef = useRef<AbortController | null>(null);
  const cancelledByUserRef = useRef(false);
  const startTimeRef = useRef<number>(0);

  useEffect(() => {
    let active = true;
    fetchApiHealth()
      .then((h) => {
        if (!active) return;
        setHealthState(h.temporal?.connected ? 'connected' : 'offline');
      })
      .catch(() => {
        if (!active) return;
        setHealthState('offline');
      });
    return () => {
      active = false;
    };
  }, []);

  // Live elapsed timer + Temporal workflow query polling while request is in flight.
  useEffect(() => {
    if (!isLoading || !activeWorkflowId) return;

    const timer = window.setInterval(() => {
      setElapsedMs(Date.now() - startTimeRef.current);
    }, 100);

    const poller = window.setInterval(async () => {
      const status = await fetchWorkflowStatus(activeWorkflowId);
      if (status?.progress) {
        setLiveProgress(status.progress);
      }
    }, 350);

    return () => {
      window.clearInterval(timer);
      window.clearInterval(poller);
    };
  }, [isLoading, activeWorkflowId]);

  const runSearch = async (overrideMode?: SimulationMode) => {
    const mode = overrideMode ?? simulationMode;
    const validation = validateSearchRequest({
      city,
      checkIn,
      checkOut,
      simulationMode: mode,
    });

    if (!validation.valid) {
      setValidationError(validation.errors.join(' '));
      return;
    }

    setValidationError(null);
    setRequestError(null);
    setResult(null);
    setLiveProgress(null);
    setIsCancelling(false);
    cancelledByUserRef.current = false;

    const workflowId = generateWorkflowId(city);
    setActiveWorkflowId(workflowId);
    setElapsedMs(0);
    startTimeRef.current = Date.now();
    setIsLoading(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await searchHotels(
        {
          city: city.trim(),
          checkIn,
          checkOut,
          workflowId,
          simulationMode: mode,
        },
        controller.signal
      );

      setResult(response);
      setElapsedMs(response.durationMs || Date.now() - startTimeRef.current);
      setHealthState('connected');
    } catch (err) {
      if (cancelledByUserRef.current || (err instanceof DOMException && err.name === 'AbortError')) {
        setResult({
          status: 'cancelled',
          workflowId,
          city: city.trim(),
          checkIn,
          checkOut,
          bestOffer: null,
          hotels: [],
          comparedOffers: [],
          supplierStatuses: {
            supplierA: { supplier: 'supplierA', state: 'cancelled', count: 0, cancelledReason: 'Cancelled by user' },
            supplierB: { supplier: 'supplierB', state: 'cancelled', count: 0, cancelledReason: 'Cancelled by user' },
          },
          message: 'Search was cancelled by user.',
          durationMs: Date.now() - startTimeRef.current,
          simulationMode: mode,
        });
      } else {
        setRequestError(err instanceof Error ? err.message : 'Unexpected error while searching hotels.');
      }
    } finally {
      setIsLoading(false);
      setIsCancelling(false);
      abortRef.current = null;
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch();
  };

  const handleCancel = async () => {
    if (!activeWorkflowId || isCancelling) return;
    setIsCancelling(true);
    cancelledByUserRef.current = true;
    try {
      await cancelHotelSearch(activeWorkflowId);
    } catch {
      // Fallback: still abort client fetch.
    }
    abortRef.current?.abort();
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              H
            </div>
            <div>
              <h1>Hotel Rate Comparator</h1>
              <p className="brand-sub">Orchestrated with Temporal Workflows</p>
            </div>
          </div>

          <div className="topbar-actions">
            <span
              className={`health-pill health-${healthState}`}
              title="Temporal server connection status"
            >
              <span className="health-dot" />
              {healthState === 'connected'
                ? 'Temporal Ready'
                : healthState === 'checking'
                  ? 'Checking Temporal...'
                  : 'Temporal Offline'}
            </span>
            <button
              type="button"
              className="btn btn-secondary mobile-only"
              onClick={() => setDrawerOpen(true)}
            >
              Scenarios
            </button>
          </div>
        </div>
      </header>

      <main className="main-container">
        <SearchForm
          city={city}
          checkIn={checkIn}
          checkOut={checkOut}
          isLoading={isLoading}
          isCancelling={isCancelling}
          validationError={validationError}
          onCityChange={setCity}
          onCheckInChange={setCheckIn}
          onCheckOutChange={setCheckOut}
          onSubmit={handleSubmit}
          onCancel={handleCancel}
        />

        <div className="workspace-grid">
          <aside className="sidebar desktop-only">
            <DemoPresets
              selectedMode={simulationMode}
              disabled={isLoading}
              onSelect={setSimulationMode}
            />
          </aside>

          <div className="content-area">
            {activeWorkflowId && (isLoading || result) && (
              <WorkflowProgressCard
                workflowId={activeWorkflowId}
                isLoading={isLoading}
                progress={liveProgress}
                supplierStatuses={result?.supplierStatuses}
                elapsedMs={elapsedMs}
                durationMs={result?.durationMs}
              />
            )}

            {isLoading && <ResultsSkeleton />}

            {!isLoading && requestError && (
              <StatusBanner
                tone="error"
                title="Unable to Complete Search"
                message={requestError}
                onRetry={() => void runSearch()}
              />
            )}

            {!isLoading && !requestError && result?.status === 'cancelled' && (
              <StatusBanner
                tone="cancelled"
                title="Search Cancelled"
                message={result.message || 'The Temporal workflow was cancelled gracefully.'}
                onRetry={() => void runSearch()}
              />
            )}

            {!isLoading && !requestError && result?.status === 'empty' && (
              <StatusBanner
                tone="empty"
                title="No hotels found"
                message="Both Supplier A and Supplier B returned empty results for this search. Try another city or simulation scenario."
                onRetry={() => void runSearch('normal')}
              />
            )}

            {!isLoading && !requestError && result?.status === 'error' && (
              <StatusBanner
                tone="error"
                title="All Suppliers Failed"
                message={result.message}
                onRetry={() => void runSearch()}
              />
            )}

            {!isLoading && !requestError && result?.status === 'success' && (
              <ResultsView
                result={result}
                priceMode={priceMode}
                onPriceModeChange={setPriceMode}
              />
            )}

            {!isLoading && !requestError && !result && (
              <div className="empty-hero">
                <h2>Compare live supplier rates in parallel</h2>
                <p>
                  Choose a city, dates, and optional simulation scenario, then hit{' '}
                  <strong>Compare Rates</strong> to launch a Temporal workflow querying Supplier A
                  and Supplier B concurrently with retries, 5-second slow-supplier cancellation,
                  and deterministic tie-breaking.
                </p>
              </div>
            )}
          </div>
        </div>
      </main>

      <MobileDrawer
        open={drawerOpen}
        title="Simulation Scenarios"
        onClose={() => setDrawerOpen(false)}
      >
        <DemoPresets
          selectedMode={simulationMode}
          disabled={isLoading}
          onSelect={(mode) => {
            setSimulationMode(mode);
            setDrawerOpen(false);
          }}
        />
      </MobileDrawer>
    </div>
  );
}
