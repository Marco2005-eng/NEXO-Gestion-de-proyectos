export default function Loading() {
  return (
    <div className="skeleton-container" aria-busy="true" aria-label="Cargando contenido">
      <div className="skeleton-progress-bar" />
      <header className="topbar skeleton-topbar">
        <div className="breadcrumbs">
          <span className="skeleton-block" style={{ width: 110, height: 14 }} />
          <span>/</span>
          <span className="skeleton-block" style={{ width: 80, height: 14 }} />
        </div>
        <div className="topbar-actions">
          <span className="skeleton-block" style={{ width: 140, height: 32, borderRadius: 8 }} />
          <span className="skeleton-block" style={{ width: 34, height: 34, borderRadius: '50%' }} />
        </div>
      </header>

      <div className="page-content skeleton-content">
        <div className="page-heading">
          <div>
            <span className="skeleton-block" style={{ width: 120, height: 12, marginBottom: 8 }} />
            <div className="skeleton-block" style={{ width: 260, height: 32, marginBottom: 10, borderRadius: 8 }} />
            <div className="skeleton-block" style={{ width: 380, height: 16 }} />
          </div>
          <div className="page-actions">
            <span className="skeleton-block" style={{ width: 90, height: 38, borderRadius: 8 }} />
            <span className="skeleton-block" style={{ width: 130, height: 38, borderRadius: 8 }} />
          </div>
        </div>

        <div className="metrics">
          {[1, 2, 3, 4].map((i) => (
            <div className="metric-card skeleton-metric" key={i}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="skeleton-block" style={{ width: '55%', height: 14 }} />
                <span className="skeleton-block" style={{ width: 20, height: 20, borderRadius: 4 }} />
              </div>
              <div className="skeleton-block" style={{ width: '40%', height: 36, margin: '18px 0 10px', borderRadius: 8 }} />
              <span className="skeleton-block" style={{ width: '80%', height: 12 }} />
            </div>
          ))}
        </div>

        <div className="project-grid">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <article className="project-card skeleton-card" key={i}>
              <div className="card-top">
                <span className="skeleton-block" style={{ width: 38, height: 38, borderRadius: 10 }} />
                <span className="skeleton-block" style={{ width: 70, height: 22, borderRadius: 5 }} />
              </div>
              <div className="skeleton-block" style={{ width: '75%', height: 20, margin: '8px 0 14px' }} />
              <div className="skeleton-block" style={{ width: '100%', height: 14, marginBottom: 6 }} />
              <div className="skeleton-block" style={{ width: '60%', height: 14, marginBottom: 20 }} />
              <div className="skeleton-block" style={{ width: '100%', height: 6, borderRadius: 10, marginBottom: 18 }} />
              <div className="card-bottom">
                <span className="skeleton-block" style={{ width: '45%', height: 12 }} />
                <span className="skeleton-block" style={{ width: 24, height: 24, borderRadius: '50%' }} />
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
