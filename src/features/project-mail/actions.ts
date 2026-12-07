'use server';
import { requireUser } from '@/features/auth/application/session';
import { isMailId, projectMailInput, projectMailUrl, type MailContext } from './domain';
import { processProjectMail, projectMailConfigured } from './worker';

export async function loadProjectMail(projectId: string) {
  const { client } = await requireUser();
  if (!isMailId(projectId)) return { ok: false, ready: false, message: 'Selecciona un proyecto.', recipients: [], messages: [] };
  const result = await client.rpc('nexo_project_mail_context', { p_project_id: projectId });
  const context = result.data as MailContext | null;
  return {
    ok: !result.error, ready: projectMailConfigured(),
    message: result.error ? (result.error.code === 'PGRST202' ? 'Los avisos por correo aún no están habilitados. Contacta al administrador.' : 'No se pudo consultar el proyecto. Revisa tus permisos y actualiza.') : '',
    recipients: context?.recipients ?? [], messages: context?.messages ?? [],
  };
}

export async function sendProjectMail(form: FormData): Promise<{ ok: boolean; queued?: boolean; message: string }> {
  const { client } = await requireUser();
  if (!projectMailConfigured()) return { ok: false, message: 'El servicio de correo no está configurado en este entorno.' };
  let input: ReturnType<typeof projectMailInput>;
  try {
    input = projectMailInput(form);
    projectMailUrl(process.env.NEXO_SITE_URL || 'https://nexo.mundosubs.net.pe', input.projectId, null);
  } catch (error) { return { ok: false, message: error instanceof Error ? error.message : 'Revisa los datos del aviso.' }; }
  const prepared = await client.rpc('nexo_prepare_project_mail', {
    p_id: input.id, p_project_id: input.projectId, p_kind: input.kind, p_subject: input.subject,
    p_body: input.body, p_member_ids: input.memberIds, p_meeting_at: input.meetingAt,
  });
  if (prepared.error) return { ok: false, message: prepared.error.code === 'PGRST202' ? 'Los avisos por correo aún no están habilitados. Contacta al administrador.' : prepared.error.message };
  try {
    const result = await processProjectMail({ projectId: input.projectId, messageId: input.id });
    return { ok: true, queued: true, message: `Aviso registrado. ${result.sent} correos aceptados por el proveedor en este intento. Revisa el historial para ver pendientes o fallos.` };
  } catch {
    return { ok: true, queued: true, message: 'Aviso registrado. El envío queda pendiente de confirmación. Actualiza el historial o procesa los pendientes; evita crear otro aviso igual.' };
  }
}

export async function processPendingProjectMail(projectId: string) {
  const { client } = await requireUser();
  if (!isMailId(projectId)) return { ok: false, message: 'Selecciona un proyecto.' };
  // Autorizar con el usuario antes de usar la clave de servicio; el trabajador queda limitado a este proyecto.
  const allowed = await client.rpc('nexo_project_mail_context', { p_project_id: projectId });
  if (allowed.error) return { ok: false, message: 'No puedes procesar avisos en este proyecto.' };
  try {
    const result = await processProjectMail({ projectId });
    return { ok: true, message: `${result.sent} correos aceptados por el proveedor. Los reintentos pendientes respetan una espera de 5 minutos.` };
  } catch { return { ok: false, message: 'No se pudo completar el procesamiento. Actualiza el historial y revisa la configuración del correo.' }; }
}
