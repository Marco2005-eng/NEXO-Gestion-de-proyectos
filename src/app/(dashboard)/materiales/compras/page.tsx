import { loadWorkspace } from '@/features/workspace/infrastructure/load-workspace';
import { PurchasesView } from '@/features/purchases/components/purchases-view';

export const dynamic = 'force-dynamic';

export default async function ComprasPage() {
  const data = await loadWorkspace();
  return <PurchasesView data={data} />;
}
