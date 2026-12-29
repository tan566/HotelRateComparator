export type SupplierId = 'supplierA' | 'supplierB';

export type CurrencyCode = 'INR' | 'USD';

export interface HotelRate {
  hotelId: string;
  name: string;
  price: number;
}

export interface SupplierOffer extends HotelRate {
  supplier: SupplierId;
}

export type SimulationMode =
  | 'normal'
  | 'supplierA_cheaper'
  | 'supplierB_cheaper'
  | 'same_rate'
  | 'supplierA_fails'
  | 'both_fail'
  | 'supplierA_empty'
  | 'supplierB_empty'
  | 'both_empty'
  | 'supplierA_slow'
  | 'supplierB_slow'
  | 'supplierA_flaky_retry'
  | 'both_slow'
  | 'supplierA_timeout';

export interface SupplierSimulationConfig {
  delayMs?: number;
  shouldTimeout?: boolean;
  empty?: boolean;
  alwaysFail?: boolean;
  failCount?: number;
  priceMultiplier?: number;
  priceOffset?: number;
  flatPrice?: number;
  errorStatus?: number;
  errorMessage?: string;
}

export interface SupplierQueryParams {
  city: string;
  checkIn: string;
  checkOut: string;
  simulationMode?: SimulationMode;
  simulationKey?: string;
  delayMs?: number;
  shouldTimeout?: boolean;
  empty?: boolean;
  alwaysFail?: boolean;
  failCount?: number;
}

export interface SearchHotelsRequest {
  city: string;
  checkIn: string;
  checkOut: string;
  workflowId?: string;
  simulationMode?: SimulationMode;
  supplierAOverride?: SupplierSimulationConfig;
  supplierBOverride?: SupplierSimulationConfig;
  supplierTimeoutMs?: number;
}

export type SupplierExecutionState =
  | 'pending'
  | 'running'
  | 'succeeded'
  | 'empty'
  | 'failed'
  | 'timed_out'
  | 'cancelled';

export interface SupplierStatus {
  supplier: SupplierId;
  state: SupplierExecutionState;
  latencyMs?: number;
  attempts?: number;
  count: number;
  error?: string;
  cancelledReason?: string;
}

export interface ComparedOffer {
  hotelId: string;
  name: string;
  supplierAPrice: number | null;
  supplierBPrice: number | null;
  winner: SupplierId;
  winnerPrice: number;
  savings: number;
  isTie: boolean;
}

export interface WorkflowProgress {
  workflowId: string;
  phase: 'starting' | 'fetching' | 'comparing' | 'completed' | 'cancelled' | 'failed';
  supplierStatuses: Record<SupplierId, SupplierStatus>;
  startedAt: number;
  updatedAt: number;
  message?: string;
}

export type SearchResultStatus = 'success' | 'empty' | 'cancelled' | 'error';

export interface HotelComparisonResult {
  status: SearchResultStatus;
  workflowId: string;
  city: string;
  checkIn: string;
  checkOut: string;
  bestOffer: SupplierOffer | null;
  hotels: SupplierOffer[];
  comparedOffers: ComparedOffer[];
  supplierStatuses: Record<SupplierId, SupplierStatus>;
  message: string;
  durationMs: number;
  simulationMode: SimulationMode;
}

export interface WorkflowInput {
  workflowId: string;
  city: string;
  checkIn: string;
  checkOut: string;
  simulationMode?: SimulationMode;
  supplierAOverride?: SupplierSimulationConfig;
  supplierBOverride?: SupplierSimulationConfig;
  supplierTimeoutMs?: number;
  supplierBaseUrl?: string;
}

export interface ActivityFetchResult {
  supplier: SupplierId;
  hotels: HotelRate[];
  latencyMs: number;
  attempts: number;
}

export interface CityPreset {
  city: string;
  label: string;
  region: 'India' | 'Global';
}

export interface DemoPreset {
  id: SimulationMode;
  label: string;
  shortLabel: string;
  category: 'Basic' | 'Advanced';
  description: string;
  expectedOutcome: string;
}
