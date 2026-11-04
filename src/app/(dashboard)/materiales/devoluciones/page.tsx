import { loadWorkspace } from '@/features/workspace/infrastructure/load-workspace';
import { ReturnsView } from '@/features/materials/components/returns-view';

export const dynamic = 'force-dynamic';

export default async function DevolucionesPage() {
  const data = await loadWorkspace();
  return <ReturnsView data={data} />;
}
