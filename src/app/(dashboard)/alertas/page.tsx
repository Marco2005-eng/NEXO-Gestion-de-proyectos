import { loadWorkspace } from '@/features/workspace/infrastructure/load-workspace';
import Link from 'next/link';
import { Icon } from '@/components/shared/icon';

export const dynamic = 'force-dynamic';

export default async function AlertasPage() {
  const data = await loadWorkspace();
  return (
    <div className="page-content">
      <header className="page-heading">
        <div>
          <span className="eyebrow">PROYECTOS</span>
          <h1>Centro de Alertas</h1>
          <p className="muted">
            Desvíos críticos de avance, tareas vencidas y quiebres de inventario.
          </p>
        </div>
      </header>

      <div className="panel empty-state" style={{ padding: 48, textAlign: 'center' }}>
        <span className="empty-icon"><Icon name="bell" size={32} /></span>
        <h3 style={{ marginTop: 12 }}>Alertas tempranas del sistema</h3>
        <p className="muted" style={{ maxWidth: 450, margin: '8px auto 16px' }}>
          El motor unificado de alertas tempranas y umbrales configurables se activa en la Fase 3.
        </p>
        <Link href="/pendientes" className="button primary">
          Ver mis pendientes
        </Link>
      </div>
    </div>
  );
}
