import { Context } from '@temporalio/activity';
import {
  ActivityFetchResult,
  HotelRate,
  SimulationMode,
  SupplierId,
  SupplierSimulationConfig,
} from '@hotel-rate/shared';

export interface FetchSupplierInput {
  supplier: SupplierId;
  city: string;
  checkIn: string;
  checkOut: string;
  simulationMode?: SimulationMode;
  simulationKey?: string;
  override?: SupplierSimulationConfig;
  baseUrl?: string;
}

function getDefaultBaseUrl(): string {
  return process.env.SUPPLIER_BASE_URL || `http://localhost:${process.env.API_PORT || 4000}`;
}

export async function fetchSupplierRates(input: FetchSupplierInput): Promise<ActivityFetchResult> {
  const { supplier, city, checkIn, checkOut, simulationMode, simulationKey, override } = input;
  const baseUrl = (input.baseUrl || getDefaultBaseUrl()).replace(/\/+$/, '');
  const endpoint = `${baseUrl}/${supplier}/hotels`;

  const ctx = Context.current();
  const attempt = ctx.info.attempt;
  const startedAt = Date.now();

  const body: Record<string, unknown> = {
    city,
    checkIn,
    checkOut,
    simulationMode: simulationMode ?? 'normal',
    simulationKey,
  };

  if (override) {
    body.override = override;
  }

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctx.cancellationSignal,
    });
  } catch (err) {
    if (ctx.cancellationSignal.aborted) {
      throw new Error(`${supplier} activity cancelled`);
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`${supplier} network error (attempt ${attempt}): ${msg}`);
  }

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errBody = (await response.json()) as { error?: string; message?: string };
      if (errBody?.error) detail = `${detail}: ${errBody.error}`;
      else if (errBody?.message) detail = `${detail}: ${errBody.message}`;
    } catch {
      // Response body wasn't JSON.
    }
    throw new Error(`${supplier} request failed on attempt ${attempt} (${detail})`);
  }

  const data = (await response.json()) as unknown;
  if (!Array.isArray(data)) {
    throw new Error(`${supplier} returned an invalid response payload`);
  }

  const hotels: HotelRate[] = data.map((item: Partial<HotelRate>) => ({
    hotelId: String(item.hotelId ?? ''),
    name: String(item.name ?? ''),
    price: Number(item.price ?? 0),
  }));

  return {
    supplier,
    hotels,
    latencyMs: Date.now() - startedAt,
    attempts: attempt,
  };
}

export async function fetchSupplierA(
  input: Omit<FetchSupplierInput, 'supplier'>
): Promise<ActivityFetchResult> {
  return fetchSupplierRates({ ...input, supplier: 'supplierA' });
}

export async function fetchSupplierB(
  input: Omit<FetchSupplierInput, 'supplier'>
): Promise<ActivityFetchResult> {
  return fetchSupplierRates({ ...input, supplier: 'supplierB' });
}

export type SupplierActivities = {
  fetchSupplierA: typeof fetchSupplierA;
  fetchSupplierB: typeof fetchSupplierB;
};
