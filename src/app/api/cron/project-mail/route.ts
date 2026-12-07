import { timingSafeEqual } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { processProjectMail, projectMailConfigured } from '@/features/project-mail/worker';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const supplied = Buffer.from(request.headers.get('authorization') || '');
  const expected = Buffer.from(`Bearer ${secret || ''}`);
  if (!secret || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return Response.json({ error: 'No autorizado.' }, { status: 401 });
  }
  if (!projectMailConfigured()) return Response.json({ error: 'Correo sin configurar.' }, { status: 503 });
  try {
    const queued = await createAdminClient().rpc('nexo_enqueue_overdue_mail');
    if (queued.error) throw new Error('queue');
    const processed = await processProjectMail();
    return Response.json({ queued: queued.data, ...processed }, { headers: { 'Cache-Control': 'no-store' } });
  } catch { return Response.json({ error: 'No se pudo completar el procesamiento de correos.' }, { status: 500 }); }
}
