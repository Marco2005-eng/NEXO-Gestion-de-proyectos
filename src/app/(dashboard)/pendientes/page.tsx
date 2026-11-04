import { loadWorkspace } from '@/features/workspace/infrastructure/load-workspace';
import { PendingActionsView } from '@/features/pending/pending-actions-view';

export const dynamic = 'force-dynamic';

export default async function PendientesPage() {
  const data = await loadWorkspace();
  return <PendingActionsView data={data} />;
}
