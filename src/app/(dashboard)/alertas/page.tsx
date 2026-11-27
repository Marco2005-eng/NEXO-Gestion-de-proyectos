import { getSupabaseConfig } from '@/lib/supabase/config';
import { requireUser } from '@/features/auth/application/session';
import { loadShellContext } from '@/features/workspace/infrastructure/load-workspace';
import { AlertsView } from '@/features/alerts/components/alerts-view';

export const dynamic = 'force-dynamic';

export default async function AlertasPage() {
  const [data, response] = await Promise.all([
    loadShellContext(),
    getSupabaseConfig() ? requireUser().then(({ client }) => client.rpc('get_system_alerts')) : Promise.resolve({ data: [], error: null }),
  ]);
  const pageData = { ...data, systemAlerts: response.data ?? [], errors: response.error ? [...data.errors, 'systemAlerts'] : data.errors };
  return <AlertsView data={pageData} />;
}
