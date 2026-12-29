import { SupplierStatus, WorkflowProgress } from '@hotel-rate/shared';

interface WorkflowProgressProps {
  workflowId: string;
  isLoading: boolean;
  progress: WorkflowProgress | null;
  supplierStatuses?: Record<'supplierA' | 'supplierB', SupplierStatus>;
  elapsedMs: number;
  durationMs?: number;
}

const STATE_LABELS: Record<SupplierStatus['state'], string> = {
  pending: 'Queued',
  running: 'Fetching...',
  succeeded: 'Succeeded',
  empty: 'Empty []',
  failed: 'Failed',
  timed_out: 'Timed Out (Cancelled)',
  cancelled: 'Cancelled',
};

function getStateTone(state: SupplierStatus['state']): string {
  switch (state) {
    case 'succeeded':
      return 'status-ok';
    case 'running':
      return 'status-run';
    case 'empty':
      return 'status-warn';
    case 'timed_out':
    case 'cancelled':
      return 'status-cancel';
    case 'failed':
      return 'status-err';
    default:
      return 'status-idle';
  }
}

export function WorkflowProgressCard({
  workflowId,
  isLoading,
  progress,
  supplierStatuses,
  elapsedMs,
  durationMs,
}: WorkflowProgressProps) {
  const effectiveStatuses = supplierStatuses ?? progress?.supplierStatuses;
  const phase = progress?.phase ?? (isLoading ? 'fetching' : 'completed');
  const displayMs = isLoading ? elapsedMs : durationMs ?? elapsedMs;

  return (
    <section className="panel workflow-card" aria-label="Temporal workflow execution status">
      <div className="panel-header workflow-header">
        <div>
          <h3>Workflow Execution</h3>
          <code className="workflow-id" title={workflowId}>
            {workflowId}
          </code>
        </div>
        <div className="workflow-meta">
          <span className={`badge ${isLoading ? 'badge-blue' : 'badge-neutral'}`}>
            {phase.toUpperCase()}
          </span>
          <span className="elapsed">{(displayMs / 1000).toFixed(2)}s</span>
        </div>
      </div>

      {isLoading && (
        <div className="progress-track" role="progressbar" aria-label="Searching suppliers in parallel">
          <div className="progress-bar" />
        </div>
      )}

      {effectiveStatuses && (
        <div className="supplier-status-grid">
          {(['supplierA', 'supplierB'] as const).map((id) => {
            const st = effectiveStatuses[id];
            const label = id === 'supplierA' ? 'Supplier A' : 'Supplier B';
            return (
              <div key={id} className={`supplier-card ${getStateTone(st.state)}`}>
                <div className="supplier-card-top">
                  <strong>{label}</strong>
                  <span className="supplier-state">{STATE_LABELS[st.state]}</span>
                </div>
                <div className="supplier-card-meta">
                  {typeof st.latencyMs === 'number' && <span>{st.latencyMs}ms</span>}
                  {typeof st.attempts === 'number' && st.attempts > 1 && (
                    <span className="retry-pill">{st.attempts} attempts</span>
                  )}
                  {st.state === 'succeeded' && <span>{st.count} hotels</span>}
                </div>
                {(st.error || st.cancelledReason) && (
                  <p className="supplier-detail">{st.error ?? st.cancelledReason}</p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
