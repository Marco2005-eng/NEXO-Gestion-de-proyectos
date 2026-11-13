import { loadScheduleContext } from '@/features/workspace/infrastructure/load-workspace';
import { ScheduleView } from '@/features/schedule/components/schedule-view';

export const dynamic = 'force-dynamic';

export default async function CronogramaPage() {
  const data = await loadScheduleContext();
  return <ScheduleView data={data} />;
}
