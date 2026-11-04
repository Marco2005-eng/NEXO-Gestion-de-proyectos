import { loadWorkspace } from '@/features/workspace/infrastructure/load-workspace';
import Link from 'next/link';
import { Icon } from '@/components/shared/icon';

export const dynamic = 'force-dynamic';

export default async function CronogramaPage() {
  const data = await loadWorkspace();
  return (
    <div className="page-content">
      <header className="page-heading">
        <div>
          <span className="eyebrow">PROYECTOS</span>
          <h1>Cronograma</h1>
          <p className="muted">
            Planificación temporal y avance de tareas por proyecto.
          </p>
        </div>
      </header>

      <div className="panel empty-state" style={{ padding: 48, textAlign: 'center' }}>
        <span className="empty-icon"><Icon name="calendar" size={32} /></span>
        <h3 style={{ marginTop: 12 }}>Cronograma Gantt</h3>
        <p className="muted" style={{ maxWidth: 450, margin: '8px auto 16px' }}>
          La vista temporal del cronograma con cálculo ponderado de avance se activa en la Fase 2.
        </p>
        <Link href="/tareas" className="button primary">
          Ir a Tareas
        </Link>
      </div>
    </div>
  );
}
