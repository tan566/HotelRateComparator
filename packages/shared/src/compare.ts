import { ComparedOffer, HotelRate, SupplierId, SupplierOffer } from './types';

export interface ComparisonOutput {
  bestOffer: SupplierOffer | null;
  hotels: SupplierOffer[];
  comparedOffers: ComparedOffer[];
}

/**
 * Pure, deterministic comparator for Supplier A and Supplier B hotel rates.
 * Tie-breaking rule: when both suppliers return the same price for a hotel
 * (or overall best offer), Supplier A is chosen deterministically.
 */
export function compareSupplierRates(
  supplierARates: HotelRate[] | null,
  supplierBRates: HotelRate[] | null
): ComparisonOutput {
  const listA = supplierARates ?? [];
  const listB = supplierBRates ?? [];

  if (listA.length === 0 && listB.length === 0) {
    return { bestOffer: null, hotels: [], comparedOffers: [] };
  }

  const mapA = new Map<string, HotelRate>();
  for (const hotel of listA) {
    const existing = mapA.get(hotel.hotelId);
    if (!existing || hotel.price < existing.price) {
      mapA.set(hotel.hotelId, hotel);
    }
  }

  const mapB = new Map<string, HotelRate>();
  for (const hotel of listB) {
    const existing = mapB.get(hotel.hotelId);
    if (!existing || hotel.price < existing.price) {
      mapB.set(hotel.hotelId, hotel);
    }
  }

  const allHotelIds = Array.from(new Set([...mapA.keys(), ...mapB.keys()])).sort();

  const comparedOffers: ComparedOffer[] = [];
  const hotels: SupplierOffer[] = [];

  for (const hotelId of allHotelIds) {
    const a = mapA.get(hotelId);
    const b = mapB.get(hotelId);

    const name = a?.name ?? b?.name ?? hotelId;
    const priceA = a ? a.price : null;
    const priceB = b ? b.price : null;

    let winner: SupplierId;
    let winnerPrice: number;
    let savings = 0;
    let isTie = false;

    if (priceA !== null && priceB !== null) {
      if (priceA < priceB) {
        winner = 'supplierA';
        winnerPrice = priceA;
        savings = roundPrice(priceB - priceA);
      } else if (priceB < priceA) {
        winner = 'supplierB';
        winnerPrice = priceB;
        savings = roundPrice(priceA - priceB);
      } else {
        // Deterministic tie-breaker: Supplier A wins ties.
        winner = 'supplierA';
        winnerPrice = priceA;
        savings = 0;
        isTie = true;
      }
    } else if (priceA !== null) {
      winner = 'supplierA';
      winnerPrice = priceA;
    } else {
      winner = 'supplierB';
      winnerPrice = priceB as number;
    }

    comparedOffers.push({
      hotelId,
      name,
      supplierAPrice: priceA,
      supplierBPrice: priceB,
      winner,
      winnerPrice,
      savings,
      isTie,
    });

    hotels.push({
      hotelId,
      name,
      price: winnerPrice,
      supplier: winner,
    });
  }

  // Sort hotels ascending by price; tie-break by supplierA then hotelId.
  hotels.sort((x, y) => {
    if (x.price !== y.price) return x.price - y.price;
    if (x.supplier !== y.supplier) return x.supplier === 'supplierA' ? -1 : 1;
    return x.hotelId.localeCompare(y.hotelId);
  });

  comparedOffers.sort((x, y) => {
    if (x.winnerPrice !== y.winnerPrice) return x.winnerPrice - y.winnerPrice;
    if (x.winner !== y.winner) return x.winner === 'supplierA' ? -1 : 1;
    return x.hotelId.localeCompare(y.hotelId);
  });

  return {
    bestOffer: hotels[0] ?? null,
    hotels,
    comparedOffers,
  };
}

function roundPrice(value: number): number {
  return Math.round(value * 100) / 100;
}
