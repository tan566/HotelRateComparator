import {
  compareSupplierRates,
  formatCurrency,
  validateSearchRequest,
} from '@hotel-rate/shared';

describe('compareSupplierRates', () => {
  test('selects Supplier A when Supplier A is cheaper', () => {
    const result = compareSupplierRates(
      [{ hotelId: 'h1', name: 'Taj Palace', price: 9000 }],
      [{ hotelId: 'h1', name: 'Taj Palace', price: 11000 }]
    );

    expect(result.bestOffer).toEqual({
      hotelId: 'h1',
      name: 'Taj Palace',
      price: 9000,
      supplier: 'supplierA',
    });
    expect(result.comparedOffers[0].savings).toBe(2000);
    expect(result.comparedOffers[0].isTie).toBe(false);
  });

  test('selects Supplier B when Supplier B is cheaper', () => {
    const result = compareSupplierRates(
      [{ hotelId: 'h1', name: 'Taj Palace', price: 12000 }],
      [{ hotelId: 'h1', name: 'Taj Palace', price: 9500 }]
    );

    expect(result.bestOffer).toEqual({
      hotelId: 'h1',
      name: 'Taj Palace',
      price: 9500,
      supplier: 'supplierB',
    });
    expect(result.comparedOffers[0].savings).toBe(2500);
  });

  test('picks Supplier A deterministically when both suppliers return the same rate', () => {
    const result = compareSupplierRates(
      [{ hotelId: 'h1', name: 'Oberoi', price: 10000 }],
      [{ hotelId: 'h1', name: 'Oberoi', price: 10000 }]
    );

    expect(result.bestOffer?.supplier).toBe('supplierA');
    expect(result.comparedOffers[0].isTie).toBe(true);
    expect(result.comparedOffers[0].savings).toBe(0);
  });

  test('uses available supplier when the other returns empty or null', () => {
    const onlyB = compareSupplierRates(
      [],
      [{ hotelId: 'h2', name: 'Trident', price: 8200 }]
    );
    expect(onlyB.bestOffer?.supplier).toBe('supplierB');
    expect(onlyB.comparedOffers[0].supplierAPrice).toBeNull();

    const onlyA = compareSupplierRates(
      [{ hotelId: 'h3', name: 'ITC', price: 7600 }],
      null
    );
    expect(onlyA.bestOffer?.supplier).toBe('supplierA');
    expect(onlyA.comparedOffers[0].supplierBPrice).toBeNull();
  });

  test('returns empty result when both suppliers return empty', () => {
    const result = compareSupplierRates([], []);
    expect(result.bestOffer).toBeNull();
    expect(result.hotels).toEqual([]);
    expect(result.comparedOffers).toEqual([]);
  });

  test('selects cheapest per hotel and sorts overall bestOffer first', () => {
    const result = compareSupplierRates(
      [
        { hotelId: 'h1', name: 'Hotel One', price: 12000 },
        { hotelId: 'h2', name: 'Hotel Two', price: 7000 },
      ],
      [
        { hotelId: 'h1', name: 'Hotel One', price: 9000 },
        { hotelId: 'h2', name: 'Hotel Two', price: 8500 },
      ]
    );

    expect(result.bestOffer?.hotelId).toBe('h2');
    expect(result.bestOffer?.supplier).toBe('supplierA');
    expect(result.hotels[1].hotelId).toBe('h1');
    expect(result.hotels[1].supplier).toBe('supplierB');
  });

  test('deduplicates duplicate hotelIds within the same supplier by lowest price', () => {
    const result = compareSupplierRates(
      [
        { hotelId: 'h1', name: 'Hotel One', price: 9500 },
        { hotelId: 'h1', name: 'Hotel One', price: 8100 },
      ],
      [{ hotelId: 'h1', name: 'Hotel One', price: 8900 }]
    );

    expect(result.bestOffer?.price).toBe(8100);
    expect(result.bestOffer?.supplier).toBe('supplierA');
  });
});

describe('validateSearchRequest', () => {
  test('accepts a valid request', () => {
    const res = validateSearchRequest({
      city: 'Mumbai',
      checkIn: '2026-12-30',
      checkOut: '2027-01-02',
      simulationMode: 'normal',
    });
    expect(res.valid).toBe(true);
    expect(res.errors).toEqual([]);
  });

  test('rejects missing city and invalid date ordering', () => {
    const res = validateSearchRequest({
      city: '',
      checkIn: '2026-12-30',
      checkOut: '2026-12-28',
    });
    expect(res.valid).toBe(false);
    expect(res.errors.length).toBeGreaterThanOrEqual(2);
  });

  test('rejects unknown simulation mode', () => {
    const res = validateSearchRequest({
      city: 'Goa',
      checkIn: '2026-12-30',
      checkOut: '2027-01-01',
      simulationMode: 'invalid_mode' as never,
    });
    expect(res.valid).toBe(false);
  });

  test('formats INR currency correctly', () => {
    expect(formatCurrency(12500, 'INR')).toContain('12,500');
    expect(formatCurrency(12500, 'INR')).toContain('₹');
  });
});
