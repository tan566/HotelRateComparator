import http from 'http';
import { AddressInfo } from 'net';
import { HotelComparisonResult, HotelRate } from '@hotel-rate/shared';
import { createApp } from '@hotel-rate/api/app';
import { resetSimulationCounters } from '@hotel-rate/api/suppliers/simulator';
import { TemporalClientService } from '@hotel-rate/api/temporal/client';

function startTestServer(temporalService: TemporalClientService): Promise<{
  server: http.Server;
  baseUrl: string;
}> {
  const app = createApp({ temporalService });
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const addr = server.address() as AddressInfo;
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function stopServer(server: http.Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

describe('Express API and Mock Supplier endpoints', () => {
  let server: http.Server;
  let baseUrl: string;
  let mockTemporal: jest.Mocked<TemporalClientService>;

  beforeEach(async () => {
    resetSimulationCounters();
    mockTemporal = {
      executeHotelSearch: jest.fn(),
      cancelHotelSearch: jest.fn(),
      getHotelSearchStatus: jest.fn(),
      checkHealth: jest.fn().mockResolvedValue({
        connected: true,
        address: 'localhost:7233',
        namespace: 'default',
      }),
    };
    const started = await startTestServer(mockTemporal);
    server = started.server;
    baseUrl = started.baseUrl;
  });

  afterEach(async () => {
    await stopServer(server);
  });

  test('GET /supplierA/hotels and POST /supplierB/hotels return hotel lists', async () => {
    const resA = await fetch(`${baseUrl}/supplierA/hotels?city=Mumbai&checkIn=2026-12-30&checkOut=2027-01-02`);
    expect(resA.status).toBe(200);
    const hotelsA = (await resA.json()) as HotelRate[];
    expect(Array.isArray(hotelsA)).toBe(true);
    expect(hotelsA.length).toBeGreaterThan(0);
    expect(hotelsA[0]).toEqual(
      expect.objectContaining({
        hotelId: expect.any(String),
        name: expect.any(String),
        price: expect.any(Number),
      })
    );

    const resB = await fetch(`${baseUrl}/supplierB/hotels`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        city: 'Goa',
        checkIn: '2026-12-30',
        checkOut: '2027-01-02',
        simulationMode: 'supplierB_cheaper',
      }),
    });
    expect(resB.status).toBe(200);
    const hotelsB = (await resB.json()) as HotelRate[];
    expect(hotelsB.length).toBeGreaterThan(0);
  });

  test('mock supplier supports empty, 5xx error, and transient fail 2x before success', async () => {
    const emptyRes = await fetch(`${baseUrl}/supplierA/hotels?city=Jaipur&empty=true`);
    expect(emptyRes.status).toBe(200);
    expect(await emptyRes.json()).toEqual([]);

    const failRes = await fetch(`${baseUrl}/supplierA/hotels?city=Jaipur&alwaysFail=true`);
    expect(failRes.status).toBe(500);

    // Flaky retry: fails first 2 calls with 503, succeeds on call 3
    const key = 'test-retry-key';
    const r1 = await fetch(`${baseUrl}/supplierA/hotels`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        city: 'Mumbai',
        checkIn: '2026-12-30',
        checkOut: '2027-01-02',
        simulationMode: 'supplierA_flaky_retry',
        simulationKey: key,
      }),
    });
    expect(r1.status).toBe(503);

    const r2 = await fetch(`${baseUrl}/supplierA/hotels`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        city: 'Mumbai',
        checkIn: '2026-12-30',
        checkOut: '2027-01-02',
        simulationMode: 'supplierA_flaky_retry',
        simulationKey: key,
      }),
    });
    expect(r2.status).toBe(503);

    const r3 = await fetch(`${baseUrl}/supplierA/hotels`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        city: 'Mumbai',
        checkIn: '2026-12-30',
        checkOut: '2027-01-02',
        simulationMode: 'supplierA_flaky_retry',
        simulationKey: key,
      }),
    });
    expect(r3.status).toBe(200);
    const hotels = (await r3.json()) as HotelRate[];
    expect(hotels.length).toBeGreaterThan(0);
  });

  test('mock supplier respects artificial delay override', async () => {
    const start = Date.now();
    const res = await fetch(`${baseUrl}/supplierB/hotels?city=Mumbai&delayMs=180`);
    const elapsed = Date.now() - start;
    expect(res.status).toBe(200);
    expect(elapsed).toBeGreaterThanOrEqual(150);
  });

  test('POST /api/search-hotels validates payload', async () => {
    const res = await fetch(`${baseUrl}/api/search-hotels`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ city: 'M', checkIn: '2026-12-30', checkOut: '2026-12-20' }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; details: string[] };
    expect(body.error).toBe('Validation failed');
    expect(body.details.length).toBeGreaterThan(0);
  });

  test('POST /api/search-hotels delegates to Temporal client and returns result', async () => {
    const expected: HotelComparisonResult = {
      status: 'success',
      workflowId: 'wf-test-123',
      city: 'Mumbai',
      checkIn: '2026-12-30',
      checkOut: '2027-01-02',
      bestOffer: { hotelId: 'htl-01', name: 'Taj', price: 12000, supplier: 'supplierA' },
      hotels: [{ hotelId: 'htl-01', name: 'Taj', price: 12000, supplier: 'supplierA' }],
      comparedOffers: [],
      supplierStatuses: {
        supplierA: { supplier: 'supplierA', state: 'succeeded', count: 1, latencyMs: 50, attempts: 1 },
        supplierB: { supplier: 'supplierB', state: 'succeeded', count: 1, latencyMs: 70, attempts: 1 },
      },
      message: 'Compared 1 hotels.',
      durationMs: 75,
      simulationMode: 'normal',
    };
    mockTemporal.executeHotelSearch.mockResolvedValue(expected);

    const res = await fetch(`${baseUrl}/api/search-hotels`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        city: 'Mumbai',
        checkIn: '2026-12-30',
        checkOut: '2027-01-02',
        workflowId: 'wf-test-123',
      }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(expected);
    expect(mockTemporal.executeHotelSearch).toHaveBeenCalledTimes(1);
  });

  test('POST /api/search-hotels/:workflowId/cancel cancels workflow', async () => {
    mockTemporal.cancelHotelSearch.mockResolvedValue({
      cancelled: true,
      status: 'cancelling',
      message: 'Cancellation requested',
    });

    const res = await fetch(`${baseUrl}/api/search-hotels/wf-cancel-1/cancel`, {
      method: 'POST',
    });
    expect(res.status).toBe(200);
    expect(mockTemporal.cancelHotelSearch).toHaveBeenCalledWith('wf-cancel-1');
  });

  test('returns 503 when Temporal server is unavailable', async () => {
    mockTemporal.executeHotelSearch.mockRejectedValue(
      new Error('Failed to connect before the deadline: ECONNREFUSED')
    );

    const res = await fetch(`${baseUrl}/api/search-hotels`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        city: 'Mumbai',
        checkIn: '2026-12-30',
        checkOut: '2027-01-02',
      }),
    });

    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain('Temporal');
  });
});
