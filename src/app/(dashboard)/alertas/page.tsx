import { loadWorkspace } from '@/features/workspace/infrastructure/load-workspace';
import { AlertsView } from '@/features/alerts/components/alerts-view';

export const dynamic = 'force-dynamic';

export default async function AlertasPage() {
  const data = await loadWorkspace();
  return <AlertsView data={data} />;
}
