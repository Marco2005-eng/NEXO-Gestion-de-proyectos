import { loadAdjustmentsContext } from '@/features/workspace/infrastructure/load-workspace';
import { AdjustmentsView } from '@/features/materials/components/adjustments-view';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

export default async function AjustesPage() {
  const data = await loadAdjustmentsContext();

  return (
    <div className="page-content">
      <header className="page-heading">
        <div>
          <span className="eyebrow">MATERIALES</span>
          <h1>Ajustes y Traslados</h1>
          <p className="muted">
            Corrección de inventario por merma o conteo físico y transferencias formales entre almacenes.
          </p>
        </div>
        <div className="page-heading-actions">
          <Link href="/materiales" className="button secondary">
            ← Volver a Materiales
          </Link>
        </div>
      </header>

      <AdjustmentsView data={data} />
    </div>
  );
}
