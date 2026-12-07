import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { projectMailUrl, type QueuedMail } from './domain';
import { projectMailEmail } from './email-template';

export const projectMailConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.SUPABASE_SECRET_KEY);

export async function processProjectMail(options: { projectId?: string; messageId?: string; limit?: number } = {}) {
  if (!projectMailConfigured()) throw new Error('El servicio de correo no está configurado.');
  const origin = process.env.NEXO_SITE_URL || 'https://nexo.mundosubs.net.pe';
  projectMailUrl(origin, 'check', null);
  const admin = createAdminClient();
  const deadline = Date.now() + 40000;
  let sent = 0, failed = 0;
  for (let i = 0; i < (options.limit ?? 25) && Date.now() < deadline - 9000; i++) {
    const claim = await admin.rpc('nexo_claim_project_mail', { p_project_id: options.projectId ?? null, p_message_id: options.messageId ?? null });
    if (claim.error) throw new Error('No se pudo consultar la cola de correos.');
    if (!claim.data) break;
    const { delivery, message } = claim.data as QueuedMail;
    let providerId: string | null = null;
    let error: string | null = null;
    let retry = true;
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(8000),
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json',
          'Idempotency-Key': `nexo-project-mail/${delivery.id}`,
        },
        body: JSON.stringify({
          from: process.env.RESEND_FROM_EMAIL || 'Nexo <invitaciones@correo.nexo.mundosubs.net.pe>',
          to: [delivery.recipient_email],
          ...projectMailEmail(message, projectMailUrl(origin, message.project_id, message.task_id)),
        }),
      });
      if (response.ok) {
        const result = await response.json() as { id?: string };
        if (!result.id) throw new Error('Respuesta del proveedor sin identificador.');
        providerId = result.id;
      } else {
        error = 'El proveedor no aceptó el correo (HTTP '+response.status+').';
        retry = response.status === 429 || response.status >= 500 || response.status === 409;
      }
    } catch {
      error = 'No se pudo confirmar el envío. Se reintentará con el mismo identificador.';
    }
    // Si falla esta escritura, el arrendamiento vence y el siguiente intento usa la misma clave.
    const saved = await admin.rpc('nexo_finish_project_mail', {
      p_id: delivery.id, p_lease_token: delivery.lease_token, p_provider_id: providerId, p_error: error, p_retry: retry,
    });
    if (saved.error || !saved.data) throw new Error('No se pudo confirmar el estado del envío. Actualiza el historial antes de crear otro aviso.');
    if (providerId) sent++; else failed++;
    // Respeta la cuota habitual del proveedor y reduce errores 429.
    await new Promise(resolve => setTimeout(resolve, 600));
  }
  return { sent, failed };
}
