import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { InvitationAcceptForm, InvitationVerifyForm } from '@/features/invitations/accept-form';
export const metadata: Metadata = { title: 'Aceptar invitación | Nexo', robots: { index: false, follow: false }, referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';
export default async function AcceptPage({ searchParams }: { searchParams: Promise<{ id?: string; version?: string; token_hash?: string; type?: string }> }) {
  const params = await searchParams;
  const id = params.id ?? '';
  const version = Number(params.version);
  const invalid = (message: string) => <main className="login card"><span className="eyebrow">Nexo</span><h2>Invitación al proyecto</h2><p className="notice">{message}</p><Link href="/iniciar-sesion">Ir a iniciar sesión</Link></main>;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !Number.isInteger(version) || version < 1) return invalid('Abre el enlace completo que recibiste por correo.');
  if (params.token_hash) {
    // Reopening a used email link is safe when this recipient already has a valid session.
    let alreadyVerified = false;
    try {
      const client = await createClient();
      const { data } = await client.auth.getUser();
      if (data.user) {
        const { data: current } = await createAdminClient().from('email_invitations').select('email,status,version,expires_at').eq('id',id).eq('auth_user_id',data.user.id).single();
        alreadyVerified = Boolean(current && current.email === data.user.email?.toLowerCase() && (current.status === 'accepted' || (current.status === 'sent' && current.version === version && new Date(current.expires_at).getTime() > Date.now())));
      }
    } catch { /* The explicit verification form below remains available. */ }
    if (alreadyVerified) redirect(`/aceptar-invitacion?id=${id}&version=${version}`);
    return <main className="login card"><span className="eyebrow">Nexo</span><h2>Te invitamos al equipo</h2><InvitationVerifyForm id={id} version={String(version)} token={params.token_hash} type={params.type??''}/></main>;
  }
  try {
    const client = await createClient();
    const { data: identity } = await client.auth.getUser();
    if (!identity.user) return invalid('Abre el enlace de tu correo para verificar tu identidad antes de aceptar.');
    const admin = createAdminClient();
    const { data: invitation } = await admin.from('email_invitations').select('*').eq('id', id).eq('auth_user_id', identity.user.id).single();
    if (!invitation || invitation.email !== identity.user.email?.toLowerCase()) return invalid('Esta invitación no corresponde a la cuenta con la que ingresaste.');
    if (invitation.status === 'accepted') return <main className="login card"><h2>Invitación aceptada</h2><p>Ya puedes acceder al proyecto.</p><Link className="button primary" href="/">Entrar a Nexo</Link></main>;
    if (invitation.status !== 'sent' || invitation.version !== version || new Date(invitation.expires_at).getTime() <= Date.now()) return invalid('La invitación venció o fue cancelada. Solicita un nuevo envío.');
    const [project, organization, role] = await Promise.all([admin.from('projects').select('name').eq('id', invitation.project_id).single(), admin.from('organizations').select('name').eq('id', invitation.organization_id).single(), admin.from('roles').select('name').eq('id', invitation.role_id).single()]);
    if (project.error || organization.error || role.error) return invalid('El proyecto no está disponible. Consulta a quien te invitó.');
    return <main className="login card"><span className="eyebrow">Nexo</span><h2>Únete al proyecto</h2><p>{identity.user.email}</p><dl className="invitation-access"><div><dt>Organización</dt><dd>{organization.data.name}</dd></div><div><dt>Proyecto</dt><dd>{project.data.name}</dd></div><div><dt>Tu rol</dt><dd>{role.data.name}</dd></div></dl><InvitationAcceptForm id={id} version={version} requiresPassword={invitation.requires_password}/></main>;
  } catch { return invalid('No se pudo consultar la invitación. Intenta nuevamente más tarde.'); }
}
