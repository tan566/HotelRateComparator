import {
  HotelComparisonResult,
  SearchHotelsRequest,
  WorkflowProgress,
} from '@hotel-rate/shared';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') || '';

export interface ApiHealthResponse {
  status: string;
  temporal: {
    connected: boolean;
    address: string;
    namespace: string;
    error?: string;
  };
}

export async function fetchApiHealth(): Promise<ApiHealthResponse> {
  const res = await fetch(`${API_BASE}/health`);
  if (!res.ok) throw new Error(`Health check failed (${res.status})`);
  return (await res.json()) as ApiHealthResponse;
}

export async function searchHotels(
  payload: SearchHotelsRequest,
  signal?: AbortSignal
): Promise<HotelComparisonResult> {
  const res = await fetch(`${API_BASE}/api/search-hotels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  const data = await res.json().catch(() => ({}));

  if (data && typeof data === 'object' && 'status' in data && 'supplierStatuses' in data) {
    return data as HotelComparisonResult;
  }

  if (!res.ok) {
    const errMsg =
      (data && (data.message || data.error)) ||
      `Request failed with status ${res.status}`;
    const details =
      data && Array.isArray(data.details) ? ` ${data.details.join(' ')}` : '';
    throw new Error(`${errMsg}${details}`);
  }

  return data as HotelComparisonResult;
}

export async function cancelHotelSearch(workflowId: string): Promise<void> {
  await fetch(`${API_BASE}/api/search-hotels/${encodeURIComponent(workflowId)}/cancel`, {
    method: 'POST',
  });
}

export async function fetchWorkflowStatus(
  workflowId: string
): Promise<{ executionStatus: string; progress?: WorkflowProgress } | null> {
  try {
    const res = await fetch(
      `${API_BASE}/api/search-hotels/${encodeURIComponent(workflowId)}/status`
    );
    if (!res.ok) return null;
    return (await res.json()) as { executionStatus: string; progress?: WorkflowProgress };
  } catch {
    return null;
  }
}

export function generateWorkflowId(city: string): string {
  const slug = city.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'search';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `hotel-search-${slug}-${rand}`;
}
