import { loadWorkspace } from '@/features/workspace/infrastructure/load-workspace';
import Link from 'next/link';
import { Icon } from '@/components/shared/icon';

export const dynamic = 'force-dynamic';

export default async function AjustesPage() {
  const data = await loadWorkspace();
  return (
    <div className="page-content">
      <header className="page-heading">
        <div>
          <span className="eyebrow">MATERIALES</span>
          <h1>Ajustes y Traslados</h1>
          <p className="muted">
            Corrección de inventario por merma o conteo físico y transferencias entre almacenes.
          </p>
        </div>
      </header>

      <div className="panel empty-state" style={{ padding: 48, textAlign: 'center' }}>
        <span className="empty-icon"><Icon name="grid" size={32} /></span>
        <h3 style={{ marginTop: 12 }}>Ajustes y traslados de almacén</h3>
        <p className="muted" style={{ maxWidth: 450, margin: '8px auto 16px' }}>
          Los ajustes de inventario con motivo obligatorio y guía de traslado se completan en la Fase 7.
        </p>
        <Link href="/materiales" className="button primary">
          Volver a Inventario
        </Link>
      </div>
    </div>
  );
}
