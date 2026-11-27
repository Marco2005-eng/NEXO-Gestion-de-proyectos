import { getSupabaseConfig } from '@/lib/supabase/config';
import { requireUser } from '@/features/auth/application/session';
import { loadShellContext } from '@/features/workspace/infrastructure/load-workspace';
import { PendingActionsView } from '@/features/pending/pending-actions-view';

export const dynamic = 'force-dynamic';

export default async function PendientesPage() {
  const [data, response] = await Promise.all([
    loadShellContext(),
    getSupabaseConfig() ? requireUser().then(({ client }) => client.rpc('get_my_pending_actions')) : Promise.resolve({ data: [], error: null }),
  ]);
  const pageData = { ...data, pendingActions: response.data ?? [], errors: response.error ? [...data.errors, 'pendingActions'] : data.errors };
  return <PendingActionsView data={pageData} />;
}
