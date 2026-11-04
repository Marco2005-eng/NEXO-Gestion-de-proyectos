import { loadWorkspace } from '@/features/workspace/infrastructure/load-workspace';
import Link from 'next/link';
import { Icon } from '@/components/shared/icon';

export const dynamic = 'force-dynamic';

export default async function ComprasPage() {
  const data = await loadWorkspace();
  return (
    <div className="page-content">
      <header className="page-heading">
        <div>
          <span className="eyebrow">MATERIALES</span>
          <h1>Registro de Compras</h1>
          <p className="muted">
            Ingreso de materiales con comprobante tributario y afectación presupuestal.
          </p>
        </div>
      </header>

      <div className="panel empty-state" style={{ padding: 48, textAlign: 'center' }}>
        <span className="empty-icon"><Icon name="download" size={32} /></span>
        <h3 style={{ marginTop: 12 }}>Compras de materiales</h3>
        <p className="muted" style={{ maxWidth: 450, margin: '8px auto 16px' }}>
          El módulo de compras con comprobante obligatorio y adjuntos se completa en la Fase 4.
        </p>
        <Link href="/materiales" className="button primary">
          Volver a Inventario
        </Link>
      </div>
    </div>
  );
}
