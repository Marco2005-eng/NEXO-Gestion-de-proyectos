import { loadSystemContext } from '@/features/workspace/infrastructure/load-workspace';
import { OrganizationManagement } from '@/features/administration/components/organization-management';

export const dynamic = 'force-dynamic';

export default async function SystemPage() {
  const data = await loadSystemContext();
  if (!data.platformAdmin) {
    return (
      <div className="page-content">
        <h1>Administración del sistema</h1>
        <p>Esta sección es exclusiva del superadministrador de Nexo.</p>
      </div>
    );
  }
  return (
    <div className="page-content">
      <OrganizationManagement
        system
        data={data}
        organizationId={String(data.organizations[0]?.id ?? '')}
        users={data.platformUsers}
      />
    </div>
  );
}
