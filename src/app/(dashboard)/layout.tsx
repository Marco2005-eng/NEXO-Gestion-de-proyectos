import { WorkspaceSelectionProvider } from '@/features/workspace/components/selection-provider';
import { AppShell } from '@/components/layout/app-shell';
import { getSupabaseConfig } from '@/lib/supabase/config';
import { loadShellContext } from '@/features/workspace/infrastructure/load-workspace';
import { requireUser } from '@/features/auth/application/session';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const connected = Boolean(getSupabaseConfig());
  if (connected) await requireUser();
  const data = connected ? await loadShellContext() : null;
  const grants = data?.grants ?? [];
  const pendingCount = (data?.pendingActions ?? []).length;
  const alertCount = (data?.systemAlerts ?? []).length;

  return (
    <WorkspaceSelectionProvider
      key={data?.userId ?? 'offline'}
      data={data ?? { userId: 'offline', organizations: [], projects: [] }}
    >
      <AppShell
        connected={connected}
        userName={data?.userName ?? 'Usuario'}
        userEmail={data?.userEmail ?? ''}
        notifications={data?.notifications ?? []}
        grants={grants}
        platformAdmin={data?.platformAdmin}
        organizations={data?.organizations ?? []}
        pendingCount={pendingCount}
        alertCount={alertCount}
      >
        {children}
      </AppShell>
    </WorkspaceSelectionProvider>
  );
}
