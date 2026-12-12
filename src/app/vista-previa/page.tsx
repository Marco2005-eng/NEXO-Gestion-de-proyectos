import {WorkspaceSelectionProvider} from '@/features/workspace/components/selection-provider';
import { AppShell } from '@/components/layout/app-shell';
import { Workspace } from '@/features/workspace/components/workspace';
import { previewData } from '@/features/workspace/infrastructure/preview-data';
import { PurchasesView } from '@/features/purchases/components/purchases-view';
export default async function Preview({searchParams}:{searchParams:Promise<{modulo?:string}>}) {
  const {modulo}=await searchParams;
  return (
    <WorkspaceSelectionProvider data={previewData}>
      <AppShell
        connected={false}
        userName={previewData.userName}
        notifications={previewData.notifications}
        grants={previewData.grants}
        organizations={previewData.organizations}
      >
        {modulo==='materiales/compras'?<PurchasesView data={previewData}/>:<Workspace key={modulo ?? 'resumen'} data={previewData} module={modulo ?? 'resumen'} />}
      </AppShell>
    </WorkspaceSelectionProvider>
  );
}
