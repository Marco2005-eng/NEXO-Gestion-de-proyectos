import { hasGrant, type Row, type WorkspaceData } from '@/features/workspace/domain/types';

export const requestStages = ['Pedido', 'Aprobación', 'Entrega y recepción', 'Uso y devolución', 'Cierre'] as const;
export type RequestAction = 'edit' | 'submit' | 'approve' | 'correct' | 'reject' | 'reserve' | 'deliver' | 'receive' | 'regenerate_code' | 'return' | 'usage' | 'returns' | 'close' | 'cancel';
export type SuggestedAction = { id: RequestAction; label: string };

export function requestStage(status: unknown): number {
  if (['draft', 'needs_changes'].includes(String(status))) return 0;
  if (status === 'pending') return 1;
  if (['approved', 'reserved', 'partially_delivered'].includes(String(status))) return 2;
  if (['delivered', 'received', 'in_use', 'usage_reported', 'returned'].includes(String(status))) return 3;
  return 4;
}

// Rejected reports do not occupy quantities and can be replaced by a new report.
export function itemAccounting(item: Row, data: WorkspaceData) {
  const returns = data.returnItems.filter(line => line.request_item_id === item.id && data.returns.some(ret => ret.id === line.return_id && ['registered', 'verified'].includes(String(ret.status))));
  const usage = data.usageReportItems.filter(line => line.request_item_id === item.id && data.usageReports.some(report => report.id === line.usage_report_id && ['pending_verification', 'verified'].includes(String(report.status))));
  const returned = returns.reduce((sum, line) => sum + Number(line.quantity ?? 0), 0);
  const used = usage.reduce((sum, line) => sum + Number(line.quantity_used ?? 0), 0);
  return { returned, used, available: Math.max(Number(item.quantity_delivered ?? 0) - returned - used, 0) };
}

export function requestGuidance(request: Row, data: WorkspaceData) {
  const status = String(request.status_code);
  const project = data.projects.find(p => p.id === request.project_id);
  const org = String(request.organization_id);
  const allowed = (code: string) => Boolean(data.platformAdmin || hasGrant(data.grants, code, org, String(request.project_id), project?.area_id as string | null));
  const owner = data.members.some(m => m.id === request.requested_by_member_id && m.user_id === data.userId && m.organization_id === org && m.status === 'active');
  const manage = allowed('material.manage_stock') || allowed('organization.manage');
  const approve = allowed('material.approve');
  const actions: SuggestedAction[] = [];
  const add = (id: RequestAction, label: string) => actions.push({ id, label });
  const terminal = ['closed', 'cancelled', 'rejected'].includes(status);
  let message = 'Consulta el estado y el historial de esta solicitud.';
  if (terminal) return { stage: 4, terminal, message: status === 'closed' ? 'Solicitud cerrada. Puedes consultar sus movimientos y comprobantes.' : 'Solicitud finalizada. El historial se conserva.', actions };
  const items = data.requestItems.filter(i => i.request_id === request.id);
  const pendingDeliveries = data.deliveries.some(d => d.request_id === request.id && !d.confirmed_at);
  const pendingReturns = data.returns.some(r => r.request_id === request.id && r.status === 'registered');
  const reports = data.usageReports.filter(r => r.request_id === request.id);
  const pendingUsage = reports.find(r => r.status === 'pending_verification');
  const available = items.some(item => itemAccounting(item, data).available > 0);
  const consumableAvailable = items.some(item => itemAccounting(item, data).available > 0 && data.materials.find(material => material.id === item.material_id)?.material_kind !== 'returnable');
  const canReport = owner || manage;
  if (['draft', 'needs_changes'].includes(status)) {
    message = status === 'needs_changes' ? 'Corrige el pedido y vuelve a enviarlo a aprobación.' : 'Completa el pedido y envíalo a aprobación.';
    if (owner) { add('edit', 'Editar pedido'); if (allowed('material.request')) add('submit', 'Enviar a aprobación'); }
  } else if (status === 'pending') {
    message = 'Un aprobador distinto del solicitante debe revisar el pedido.';
    if (!owner && approve) { add('approve', 'Aprobar pedido'); add('correct', 'Pedir corrección'); add('reject', 'Rechazar pedido'); }
  } else if (status === 'approved') {
    message = 'Almacén debe reservar las cantidades aprobadas antes de entregarlas.';
    if (manage) add('reserve', 'Preparar materiales');
  } else if (['reserved', 'partially_delivered'].includes(status)) {
    message = pendingDeliveries ? 'Hay una entrega por confirmar. El saldo reservado se puede entregar después.' : 'Almacén puede registrar la entrega total o parcial.';
    if (owner && pendingDeliveries) add('receive', 'Confirmar recepción');
    if (manage && items.some(i => Number(i.quantity_reserved) > 0)) add('deliver', 'Registrar entrega');
  } else {
    message = 'Registra lo usado y devuelve lo que sobra. Después podrás cerrar el pedido.';
    if (pendingDeliveries) {
      message = 'Falta confirmar una entrega con el código de almacén.';
      if (owner) add('receive', 'Confirmar recepción');
    } else {
      if (pendingUsage) {
        message = 'El consumo está pendiente de revisión por otro supervisor.';
        const isReporter = data.members.some(member => member.id === pendingUsage.reported_by_member_id && member.user_id === data.userId);
        if (allowed('task.review') || approve || allowed('project.manage') || allowed('organization.manage') || canReport) add('usage', isReporter && !data.platformAdmin ? 'Ver consumo enviado' : 'Revisar consumo');
      } else if (consumableAvailable && canReport) {
        add('usage', reports.some(r => r.status === 'rejected') ? 'Corregir consumo' : 'Registrar consumo');
      }
      if (available && canReport) add('return', 'Devolver materiales');
      if (pendingReturns) {
        message = 'Almacén debe verificar los materiales devueltos.';
        if (manage || allowed('material.return_verify')) add('returns', 'Verificar devolución');
      }
      if (!pendingUsage && !pendingReturns && !available && (owner || manage || approve)) {
        message = 'El uso y las devoluciones están registrados. Cierra el pedido para finalizar.';
        add('close', 'Cerrar pedido');
      } else if (!pendingUsage && !pendingReturns && available && allowed('organization.manage')) {
        add('close', 'Cerrar con justificación');
      }
    }
  }
  if (pendingDeliveries && manage) add('regenerate_code', 'Gestionar código de entrega');
  if ((owner && ['draft', 'needs_changes', 'pending'].includes(status)) || ((manage || approve) && ['approved', 'reserved', 'partially_delivered'].includes(status))) add('cancel', 'Cancelar pedido');
  return { stage: actions.some(action => action.id === 'close') && !available ? 4 : requestStage(status), terminal, message, actions };
}
