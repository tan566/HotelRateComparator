import { HotelRate } from '@hotel-rate/shared';

const CITY_CATALOG: Record<string, HotelRate[]> = {
  mumbai: [
    { hotelId: 'htl-01', name: 'The Taj Mahal Palace', price: 18500 },
    { hotelId: 'htl-02', name: 'Trident Nariman Point', price: 12400 },
    { hotelId: 'htl-03', name: 'The Oberoi Mumbai', price: 16800 },
    { hotelId: 'htl-04', name: 'ITC Grand Central', price: 9800 },
  ],
  bengaluru: [
    { hotelId: 'htl-01', name: 'The Leela Palace Bengaluru', price: 15200 },
    { hotelId: 'htl-02', name: 'Taj West End', price: 13900 },
    { hotelId: 'htl-03', name: 'ITC Gardenia', price: 11400 },
    { hotelId: 'htl-04', name: 'Shangri-La Bengaluru', price: 10200 },
  ],
  goa: [
    { hotelId: 'htl-01', name: 'Taj Exotica Resort & Spa', price: 17600 },
    { hotelId: 'htl-02', name: 'W Goa Vagator', price: 14800 },
    { hotelId: 'htl-03', name: 'Alila Diwa Goa', price: 11200 },
    { hotelId: 'htl-04', name: 'Novotel Goa Dona Sylvia', price: 7900 },
  ],
  jaipur: [
    { hotelId: 'htl-01', name: 'Rambagh Palace', price: 24500 },
    { hotelId: 'htl-02', name: 'The Oberoi Rajvilas', price: 22900 },
    { hotelId: 'htl-03', name: 'ITC Rajputana', price: 9400 },
    { hotelId: 'htl-04', name: 'Hilton Jaipur', price: 6800 },
  ],
  'new delhi': [
    { hotelId: 'htl-01', name: 'The Imperial New Delhi', price: 16900 },
    { hotelId: 'htl-02', name: 'The Leela Palace New Delhi', price: 18200 },
    { hotelId: 'htl-03', name: 'Taj Mahal Hotel Mansingh Road', price: 14600 },
    { hotelId: 'htl-04', name: 'Eros Hotel Nehru Place', price: 7400 },
  ],
  dubai: [
    { hotelId: 'htl-01', name: 'Atlantis The Palm', price: 28500 },
    { hotelId: 'htl-02', name: 'Address Downtown', price: 23400 },
    { hotelId: 'htl-03', name: 'Jumeirah Beach Hotel', price: 25900 },
    { hotelId: 'htl-04', name: 'Rove Downtown Dubai', price: 8900 },
  ],
  singapore: [
    { hotelId: 'htl-01', name: 'Marina Bay Sands', price: 32800 },
    { hotelId: 'htl-02', name: 'Raffles Singapore', price: 41200 },
    { hotelId: 'htl-03', name: 'Pan Pacific Singapore', price: 19400 },
    { hotelId: 'htl-04', name: 'Parkroyal Collection Pickering', price: 16500 },
  ],
  london: [
    { hotelId: 'htl-01', name: 'The Savoy London', price: 34500 },
    { hotelId: 'htl-02', name: 'The Langham London', price: 29800 },
    { hotelId: 'htl-03', name: 'Corinthia London', price: 31900 },
    { hotelId: 'htl-04', name: 'CitizenM Tower of London', price: 12800 },
  ],
};

function capitalizeCity(city: string): string {
  return city
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

function nightsBetween(checkIn: string, checkOut: string): number {
  const start = Date.parse(checkIn);
  const end = Date.parse(checkOut);
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return 1;
  return Math.max(1, Math.round((end - start) / 86_400_000));
}

export function getBaseHotelsForCity(city: string, checkIn: string, checkOut: string): HotelRate[] {
  const key = city.trim().toLowerCase();
  const base = CITY_CATALOG[key];
  const nights = nightsBetween(checkIn, checkOut);
  // Small deterministic multiplier based on stay length (stays remain per-night comparable)
  const stayFactor = nights >= 5 ? 0.94 : nights >= 3 ? 0.97 : 1;

  if (base) {
    return base.map((hotel) => ({
      hotelId: hotel.hotelId,
      name: hotel.name,
      price: Math.round(hotel.price * stayFactor),
    }));
  }

  const label = capitalizeCity(city);
  return [
    { hotelId: 'htl-01', name: `Grand ${label} Palace`, price: Math.round(14500 * stayFactor) },
    { hotelId: 'htl-02', name: `${label} Imperial Suites`, price: Math.round(11200 * stayFactor) },
    { hotelId: 'htl-03', name: `The ${label} Residency`, price: Math.round(8600 * stayFactor) },
    { hotelId: 'htl-04', name: `Comfort Inn ${label}`, price: Math.round(6200 * stayFactor) },
  ];
}
