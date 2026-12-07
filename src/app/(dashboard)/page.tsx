import { loadWorkspace } from '@/features/workspace/infrastructure/load-workspace';
import { Workspace } from '@/features/workspace/components/workspace';
export const maxDuration = 60;
export default async function Page() { return <Workspace data={await loadWorkspace('resumen')} />; }
