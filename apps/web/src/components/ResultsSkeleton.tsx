export function ResultsSkeleton() {
  return (
    <section className="results-section" aria-label="Loading hotel rates" aria-busy="true">
      <div className="skeleton skeleton-hero" />
      <div className="skeleton-grid">
        {[1, 2, 3, 4].map((idx) => (
          <div key={idx} className="skeleton skeleton-card" />
        ))}
      </div>
    </section>
  );
}
