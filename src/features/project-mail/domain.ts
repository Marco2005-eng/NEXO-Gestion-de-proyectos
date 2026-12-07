export type MailKind = 'urgent' | 'meeting' | 'overdue';
export type MailRecipient = { id: string; name: string; email: string };
export type MailHistory = {
  id: string; kind: MailKind; subject: string; body: string; meeting_at: string | null;
  sender_name: string; created_at: string; total: number; sent: number; pending: number; failed: number; cancelled: number;
};
export type MailContext = { recipients: MailRecipient[]; messages: MailHistory[] };
export type QueuedMail = {
  delivery: { id: string; lease_token: string; recipient_email: string };
  message: {
    id: string; project_id: string; kind: MailKind; subject: string; body: string;
    meeting_at: string | null; project_name: string; organization_name: string; sender_name: string; task_id: string | null;
  };
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isMailId = (value: string) => uuid.test(value);

export function projectMailInput(form: FormData, now = Date.now()) {
  const id = String(form.get('id') ?? '');
  const projectId = String(form.get('project_id') ?? '');
  const kind = String(form.get('kind') ?? '');
  const subject = String(form.get('subject') ?? '').trim();
  const body = String(form.get('body') ?? '').trim();
  const memberIds = [...new Set(form.getAll('member_id').map(String))];
  const localMeeting = String(form.get('meeting_at') ?? '');
  // El formulario siempre expresa la hora de Lima, independientemente del navegador.
  let meetingAt: string | null = null;
  if (kind === 'meeting') {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localMeeting)) throw new Error('Indica la fecha y hora de la reunión en Lima.');
    const date = new Date(localMeeting + ':00-05:00');
    const expectedLocal = new Date(date.getTime() - 5 * 3600000);
    if (!Number.isFinite(date.getTime()) || date.getTime() <= now || expectedLocal.toISOString().slice(0,16) !== localMeeting) {
      throw new Error('La reunión debe tener una fecha válida y futura.');
    }
    meetingAt = date.toISOString();
  }
  if (!uuid.test(id) || !uuid.test(projectId) || !['urgent','meeting'].includes(kind)
    || !subject || subject.length > 150 || /[\r\n]/.test(subject) || !body || body.length > 4000
    || !memberIds.length || memberIds.length > 100 || memberIds.some(member => !uuid.test(member))) {
    throw new Error('Revisa el proyecto, asunto, mensaje y destinatarios (máximo 100).');
  }
  return { id, projectId, kind, subject, body, memberIds, meetingAt };
}

export function projectMailUrl(origin: string, projectId: string, taskId: string | null) {
  const base = new URL(origin);
  if ((base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost','127.0.0.1'].includes(base.hostname)))
    || base.username || base.password || base.pathname !== '/' || base.search || base.hash) {
    throw new Error('La dirección pública de Nexo no está configurada correctamente.');
  }
  const url = new URL(taskId ? '/tareas' : '/proyectos', base);
  url.searchParams.set('proyecto', projectId);
  if (taskId) url.searchParams.set('id', taskId);
  return url.toString();
}

export const mailKindLabel = (kind: MailKind) => ({ urgent: 'Aviso urgente', meeting: 'Reunión', overdue: 'Tarea retrasada' })[kind];
