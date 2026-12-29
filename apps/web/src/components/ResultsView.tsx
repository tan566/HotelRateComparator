import {
  formatCurrency,
  HotelComparisonResult,
  SupplierId,
} from '@hotel-rate/shared';

export type PriceDisplayMode = 'inr' | 'raw' | 'both';

interface ResultsViewProps {
  result: HotelComparisonResult;
  priceMode: PriceDisplayMode;
  onPriceModeChange: (mode: PriceDisplayMode) => void;
}

function supplierLabel(id: SupplierId): string {
  return id === 'supplierA' ? 'Supplier A' : 'Supplier B';
}

function formatPrice(amount: number | null, mode: PriceDisplayMode): string {
  if (amount === null) return '—';
  if (mode === 'raw') return String(amount);
  if (mode === 'inr') return formatCurrency(amount, 'INR');
  return `${formatCurrency(amount, 'INR')} (${amount})`;
}

export function ResultsView({ result, priceMode, onPriceModeChange }: ResultsViewProps) {
  const best = result.bestOffer;

  return (
    <section className="results-section" aria-label="Hotel rate comparison results">
      {best && (
        <div className="best-offer-card">
          <div>
            <span className="best-eyebrow">Best Overall Rate</span>
            <h2 className="best-hotel-name">{best.name}</h2>
            <p className="best-meta">
              {result.city} &middot; {result.checkIn} to {result.checkOut} &middot;{' '}
              <span className={`supplier-pill pill-${best.supplier}`}>
                {supplierLabel(best.supplier)}
              </span>
            </p>
          </div>
          <div className="best-price-block">
            <div className="best-price">{formatPrice(best.price, priceMode === 'both' ? 'inr' : priceMode)}</div>
            {priceMode === 'both' && <div className="best-price-raw">Raw: {best.price}</div>}
            <span className="best-unit">per night</span>
          </div>
        </div>
      )}

      <div className="results-toolbar">
        <div>
          <h3>Rate Comparison ({result.comparedOffers.length} Hotels)</h3>
          <p className="results-subtitle">{result.message}</p>
        </div>
        <div className="segmented" role="group" aria-label="Price display format">
          {(['inr', 'raw', 'both'] as PriceDisplayMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              className={`seg-btn ${priceMode === mode ? 'seg-btn-active' : ''}`}
              onClick={() => onPriceModeChange(mode)}
              aria-pressed={priceMode === mode}
            >
              {mode === 'inr' ? '₹ INR' : mode === 'raw' ? 'Raw' : 'Both'}
            </button>
          ))}
        </div>
      </div>

      {/* Desktop Table */}
      <div className="table-wrap desktop-only">
        <table className="comparison-table">
          <thead>
            <tr>
              <th>Hotel</th>
              <th>Supplier A</th>
              <th>Supplier B</th>
              <th>Winning Supplier</th>
              <th className="text-right">Lowest Price</th>
              <th className="text-right">Savings</th>
            </tr>
          </thead>
          <tbody>
            {result.comparedOffers.map((offer) => (
              <tr key={offer.hotelId} className={best?.hotelId === offer.hotelId ? 'row-best' : ''}>
                <td>
                  <div className="hotel-cell">
                    <strong>{offer.name}</strong>
                    <span className="hotel-id">{offer.hotelId}</span>
                  </div>
                </td>
                <td className={offer.winner === 'supplierA' ? 'price-win' : 'price-muted'}>
                  {formatPrice(offer.supplierAPrice, priceMode)}
                </td>
                <td className={offer.winner === 'supplierB' ? 'price-win' : 'price-muted'}>
                  {formatPrice(offer.supplierBPrice, priceMode)}
                </td>
                <td>
                  <span className={`supplier-pill pill-${offer.winner}`}>
                    {supplierLabel(offer.winner)}
                  </span>
                  {offer.isTie && <span className="tie-tag">Tie-break</span>}
                </td>
                <td className="text-right price-strong">
                  {formatPrice(offer.winnerPrice, priceMode)}
                </td>
                <td className="text-right savings-cell">
                  {offer.savings > 0 ? formatPrice(offer.savings, priceMode === 'both' ? 'inr' : priceMode) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="mobile-cards mobile-only">
        {result.comparedOffers.map((offer) => (
          <article
            key={offer.hotelId}
            className={`hotel-card ${best?.hotelId === offer.hotelId ? 'hotel-card-best' : ''}`}
          >
            <div className="hotel-card-head">
              <div>
                <h4>{offer.name}</h4>
                <span className="hotel-id">{offer.hotelId}</span>
              </div>
              <span className={`supplier-pill pill-${offer.winner}`}>
                {supplierLabel(offer.winner)}
              </span>
            </div>
            <div className="hotel-card-price">
              <strong>{formatPrice(offer.winnerPrice, priceMode)}</strong>
              <span>/ night</span>
              {offer.isTie && <span className="tie-tag">Tie-break</span>}
            </div>
            <div className="hotel-card-compare">
              <div>
                <span className="compare-label">Supplier A</span>
                <span className={offer.winner === 'supplierA' ? 'price-win' : 'price-muted'}>
                  {formatPrice(offer.supplierAPrice, priceMode === 'both' ? 'inr' : priceMode)}
                </span>
              </div>
              <div>
                <span className="compare-label">Supplier B</span>
                <span className={offer.winner === 'supplierB' ? 'price-win' : 'price-muted'}>
                  {formatPrice(offer.supplierBPrice, priceMode === 'both' ? 'inr' : priceMode)}
                </span>
              </div>
              <div>
                <span className="compare-label">Savings</span>
                <span className="savings-cell">
                  {offer.savings > 0 ? formatPrice(offer.savings, priceMode === 'both' ? 'inr' : priceMode) : '—'}
                </span>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
