import { loadWorkspace } from '@/features/workspace/infrastructure/load-workspace';
import Link from 'next/link';
import { Icon } from '@/components/shared/icon';

export const dynamic = 'force-dynamic';

export default async function DevolucionesPage() {
  const data = await loadWorkspace();
  return (
    <div className="page-content">
      <header className="page-heading">
        <div>
          <span className="eyebrow">MATERIALES</span>
          <h1>Devoluciones a Almacén</h1>
          <p className="muted">
            Reintegro de sobrantes de obra con verificación física en almacén.
          </p>
        </div>
      </header>

      <div className="panel empty-state" style={{ padding: 48, textAlign: 'center' }}>
        <span className="empty-icon"><Icon name="arrow" size={32} /></span>
        <h3 style={{ marginTop: 12 }}>Devoluciones y conciliación de saldos</h3>
        <p className="muted" style={{ maxWidth: 450, margin: '8px auto 16px' }}>
          La verificación de devoluciones con comprobación de estado físico se completa en la Fase 6.
        </p>
        <Link href="/solicitudes" className="button primary">
          Ver Solicitudes
        </Link>
      </div>
    </div>
  );
}
