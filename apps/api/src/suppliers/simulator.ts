import {
  HotelRate,
  SimulationMode,
  SupplierId,
  SupplierSimulationConfig,
} from '@hotel-rate/shared';

const failureCounters = new Map<string, number>();

export function resetSimulationCounters(): void {
  failureCounters.clear();
}

export function resolveSimulationConfig(
  supplier: SupplierId,
  mode: SimulationMode = 'normal',
  override?: SupplierSimulationConfig
): SupplierSimulationConfig {
  const base: SupplierSimulationConfig = {};

  switch (mode) {
    case 'supplierA_cheaper':
      base.priceMultiplier = supplier === 'supplierA' ? 0.88 : 1.04;
      break;
    case 'supplierB_cheaper':
      base.priceMultiplier = supplier === 'supplierA' ? 1.05 : 0.86;
      break;
    case 'same_rate':
      base.priceMultiplier = 1;
      break;
    case 'supplierA_fails':
      if (supplier === 'supplierA') {
        base.alwaysFail = true;
        base.errorStatus = 500;
        base.errorMessage = 'Supplier A upstream inventory service error';
      }
      break;
    case 'both_fail':
      base.alwaysFail = true;
      base.errorStatus = 502;
      base.errorMessage = `${supplier} is temporarily unavailable`;
      break;
    case 'supplierA_empty':
      if (supplier === 'supplierA') {
        base.empty = true;
      }
      break;
    case 'supplierB_empty':
      if (supplier === 'supplierB') {
        base.empty = true;
      }
      break;
    case 'both_empty':
      base.empty = true;
      break;
    case 'supplierA_slow':
      if (supplier === 'supplierA') {
        base.delayMs = 8000;
      } else {
        base.delayMs = 120;
      }
      break;
    case 'supplierB_slow':
      if (supplier === 'supplierB') {
        base.delayMs = 8000;
      } else {
        base.delayMs = 120;
      }
      break;
    case 'both_slow':
      base.delayMs = 8000;
      break;
    case 'supplierA_timeout':
      if (supplier === 'supplierA') {
        base.shouldTimeout = true;
      } else {
        base.delayMs = 120;
      }
      break;
    case 'supplierA_flaky_retry':
      if (supplier === 'supplierA') {
        base.failCount = 2;
        base.errorStatus = 503;
        base.errorMessage = 'Supplier A transient 503 — please retry';
        base.priceMultiplier = 0.9;
      } else {
        base.priceMultiplier = 1.02;
      }
      break;
    case 'normal':
    default:
      base.delayMs = supplier === 'supplierA' ? 140 : 190;
      break;
  }

  return {
    ...base,
    ...(override ?? {}),
  };
}

export function shouldFailTransiently(
  key: string,
  failCount: number
): { shouldFail: boolean; attemptNumber: number } {
  const current = (failureCounters.get(key) ?? 0) + 1;
  failureCounters.set(key, current);
  return {
    shouldFail: current <= failCount,
    attemptNumber: current,
  };
}

export function applyPricing(
  baseHotels: HotelRate[],
  supplier: SupplierId,
  mode: SimulationMode,
  config: SupplierSimulationConfig
): HotelRate[] {
  return baseHotels.map((hotel, index) => {
    let price = hotel.price;

    if (typeof config.flatPrice === 'number' && Number.isFinite(config.flatPrice)) {
      price = config.flatPrice;
    } else if (typeof config.priceMultiplier === 'number' && Number.isFinite(config.priceMultiplier)) {
      price = Math.round(price * config.priceMultiplier);
    } else if (mode === 'normal') {
      // Competitive mixed rates: Supplier A wins even indices, Supplier B wins odd indices.
      const factor =
        supplier === 'supplierA'
          ? index % 2 === 0
            ? 0.92
            : 1.06
          : index % 2 === 0
            ? 1.05
            : 0.9;
      price = Math.round(price * factor);
    }

    if (typeof config.priceOffset === 'number' && Number.isFinite(config.priceOffset)) {
      price += config.priceOffset;
    }

    return {
      hotelId: hotel.hotelId,
      name: hotel.name,
      price: Math.max(0, Math.round(price)),
    };
  });
}

export function abortableDelay(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(true);
  if (signal?.aborted) return Promise.resolve(false);

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}
