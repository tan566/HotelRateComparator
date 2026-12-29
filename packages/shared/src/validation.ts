import { SearchHotelsRequest, SimulationMode } from './types';

export const VALID_SIMULATION_MODES: ReadonlySet<SimulationMode> = new Set([
  'normal',
  'supplierA_cheaper',
  'supplierB_cheaper',
  'same_rate',
  'supplierA_fails',
  'both_fail',
  'supplierA_empty',
  'supplierB_empty',
  'both_empty',
  'supplierA_slow',
  'supplierB_slow',
  'supplierA_flaky_retry',
  'both_slow',
  'supplierA_timeout',
]);

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  sanitized?: {
    city: string;
    checkIn: string;
    checkOut: string;
    workflowId?: string;
    simulationMode: SimulationMode;
  };
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(dateStr: string): boolean {
  if (!ISO_DATE_RE.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function validateSearchRequest(body: Partial<SearchHotelsRequest> | undefined): ValidationResult {
  const errors: string[] = [];

  if (!body || typeof body !== 'object') {
    return { valid: false, errors: ['Request body must be a JSON object.'] };
  }

  const city = typeof body.city === 'string' ? body.city.trim() : '';
  const checkIn = typeof body.checkIn === 'string' ? body.checkIn.trim() : '';
  const checkOut = typeof body.checkOut === 'string' ? body.checkOut.trim() : '';
  const workflowId =
    typeof body.workflowId === 'string' && body.workflowId.trim().length > 0
      ? body.workflowId.trim()
      : undefined;
  const simulationMode: SimulationMode = body.simulationMode ?? 'normal';

  if (!city) {
    errors.push('City is required.');
  } else if (city.length < 2 || city.length > 80) {
    errors.push('City must be between 2 and 80 characters.');
  }

  if (!checkIn) {
    errors.push('Check-in date is required.');
  } else if (!isValidCalendarDate(checkIn)) {
    errors.push('Check-in date must be a valid YYYY-MM-DD date.');
  }

  if (!checkOut) {
    errors.push('Check-out date is required.');
  } else if (!isValidCalendarDate(checkOut)) {
    errors.push('Check-out date must be a valid YYYY-MM-DD date.');
  }

  if (isValidCalendarDate(checkIn) && isValidCalendarDate(checkOut) && checkOut <= checkIn) {
    errors.push('Check-out date must be after check-in date.');
  }

  if (!VALID_SIMULATION_MODES.has(simulationMode)) {
    errors.push(`Unsupported simulationMode: "${String(simulationMode)}".`);
  }

  if (workflowId && !/^[a-zA-Z0-9._:-]{3,128}$/.test(workflowId)) {
    errors.push('workflowId must be 3-128 chars using letters, numbers, ".", "_", ":", or "-".');
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    sanitized: {
      city,
      checkIn,
      checkOut,
      workflowId,
      simulationMode,
    },
  };
}

export function formatCurrency(amount: number, currency: 'INR' | 'USD' = 'INR'): string {
  if (currency === 'INR') {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(amount);
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(Math.round(amount / 84));
}
