import type {Row} from '@/features/workspace/domain/types';

export type ReportKind =
  | 'investment'
  | 'movements'
  | 'costs'
  | 'tasks'
  | 'inventory'
  | 'requests'
  | 'schedule_delays'
  | 'workload_assignee'
  | 'purchases_with_voucher'
  | 'purchases_legacy'
  | 'material_reconciliation'
  | 'pending_returnables'
  | 'audit_approvals';

export type ReportRow = {
  id: string;
  projectId: string;
  day: string;
  cells: Record<string, string | number>;
  amount?: number;
};

export const reportDay = (value: unknown) => {
  if (!value) return '';
  const text = String(value);
  if (text.length === 10 && /^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const d = new Date(text);
  if (isNaN(d.getTime())) return text.slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(d);
};

export function buildReport(kind: ReportKind, data: Record<string, Row[]>, now: Date = new Date()): ReportRow[] {
  const list = (key: string) => data[key] ?? [];
  const name = (key: string, id: unknown) => String(list(key).find(r => r.id === id)?.name ?? 'Sin asignar');
  const project = (id: unknown) => name('projects', id);
  const unit = (id: unknown) => String(list('materials').find(m => m.id === id)?.unit_of_measure ?? '');

  const profileName = (userIdOrMemberId: unknown): string => {
    if (!userIdOrMemberId) return '—';
    const member = list('members').find(m => m.id === userIdOrMemberId);
    const userId = member?.user_id ?? userIdOrMemberId;
    const prof = list('profiles').find(p => p.id === userId);
    return String(prof?.display_name ?? prof?.email ?? (member?.job_title ? `Colaborador (${member.job_title})` : 'Usuario'));
  };

  const todayIso = reportDay(now.toISOString());

  // 1. Inversión y compras (Preservado)
  if (kind === 'investment') {
    return list('investment').map(c => {
      const movement = list('movements').find(m => m.id === c.movement_id);
      return {
        id: String(c.id),
        projectId: String(c.project_id),
        day: reportDay(c.recorded_at),
        amount: c.amount === null ? undefined : Number(c.amount),
        cells: {
          Fecha: reportDay(c.recorded_at),
          Proyecto: project(c.project_id),
          Material: name('materials', movement?.material_id),
          Tipo: movement?.movement_type_code === 'initial' ? 'Inversión inicial' : 'Compra',
          Cantidad: Number(c.quantity),
          Unidad: unit(movement?.material_id),
          'Precio histórico (S/)': c.unit_cost === null ? 'Pendiente de valorizar' : Number(c.unit_cost),
          'Inversión (S/)': c.amount === null ? 'Pendiente de valorizar' : Number(c.amount)
        }
      };
    });
  }

  // 2. Movimientos (Preservado)
  if (kind === 'movements') {
    return list('movements').map(m => ({
      id: String(m.id),
      projectId: String(m.project_id ?? ''),
      day: reportDay(m.occurred_at),
      cells: {
        Fecha: reportDay(m.occurred_at),
        Proyecto: project(m.project_id),
        Material: name('materials', m.material_id),
        Unidad: unit(m.material_id),
        Almacén: name('warehouses', m.warehouse_id),
        Movimiento: Number(m.quantity_delta) > 0 ? 'Entrada' : Number(m.quantity_delta) < 0 ? 'Salida' : Number(m.reserved_delta) > 0 ? 'Reserva' : 'Liberación',
        Tipo: String(m.movement_type_code),
        Cantidad: Math.abs(Number(m.quantity_delta)) || Math.abs(Number(m.reserved_delta)),
        Motivo: String(m.reason ?? '—')
      }
    }));
  }

  // 3. Materiales entregados / Costos (Preservado)
  if (kind === 'costs') {
    return list('movements').filter(m => m.movement_type_code === 'delivery').map(m => {
      const request = list('requests').find(r => r.id === m.request_id);
      const item = list('items').find(i => i.request_id === m.request_id && i.material_id === m.material_id && i.preferred_warehouse_id === m.warehouse_id);
      const price = item?.unit_cost;
      const amount = price === null || price === undefined ? undefined : Number(m.quantity) * Number(price);
      return {
        id: String(m.id),
        projectId: String(m.project_id ?? ''),
        day: reportDay(m.occurred_at),
        amount,
        cells: {
          Solicitud: String(request?.request_number ?? '—'),
          Proyecto: project(m.project_id),
          Material: name('materials', m.material_id),
          Unidad: unit(m.material_id),
          'Cantidad entregada': Number(m.quantity),
          'Costo unitario (S/)': price === null || price === undefined ? 'Sin costo' : Number(price),
          'Costo entregado (S/)': amount ?? 'Sin costo',
          Fecha: reportDay(m.occurred_at)
        }
      };
    });
  }

  // 4. Avances y plazos de tareas (Preservado)
  if (kind === 'tasks') {
    return list('tasks').map(t => ({
      id: String(t.id),
      projectId: String(t.project_id),
      day: reportDay(t.due_date ?? t.due_at),
      cells: {
        Tarea: String(t.title),
        Proyecto: project(t.project_id),
        Estado: String(t.status_code),
        Prioridad: String(t.priority_code ?? t.priority ?? 'medium'),
        'Avance validado (%)': Number(t.progress),
        'Fecha límite': reportDay(t.due_date ?? t.due_at) || 'Sin fecha',
        Situación: t.status_code === 'completed' ? 'Completada' : t.status_code === 'cancelled' ? 'Cancelada' : (t.due_date ?? t.due_at) && reportDay(t.due_date ?? t.due_at) < todayIso ? 'Vencida' : 'Dentro del plazo'
      }
    }));
  }

  // 5. Inventario (Preservado)
  if (kind === 'inventory') {
    return list('inventory').map(i => ({
      id: String(i.material_id) + ':' + i.warehouse_id,
      projectId: String(i.warehouse_project_id ?? ''),
      day: '',
      amount: Number(i.on_hand) * Number(i.unit_cost ?? 0),
      cells: {
        Material: String(i.name),
        Unidad: String(i.unit_of_measure),
        Proyecto: project(i.warehouse_project_id),
        Almacén: String(i.warehouse_name),
        'Stock físico': Number(i.on_hand),
        Reservado: Number(i.reserved),
        Disponible: Number(i.available),
        'Valor actual (S/)': Number(i.on_hand) * Number(i.unit_cost ?? 0),
        Estado: String(i.availability_status)
      }
    }));
  }

  // 6. Solicitudes (Preservado)
  if (kind === 'requests') {
    return list('requests').map(r => ({
      id: String(r.id),
      projectId: String(r.project_id),
      day: reportDay(r.created_at),
      amount: Number(r.estimated_total ?? 0),
      cells: {
        Solicitud: String(r.request_number),
        Proyecto: project(r.project_id),
        Fecha: reportDay(r.created_at),
        Estado: String(r.status_code),
        'Monto solicitado (S/)': Number(r.estimated_total ?? 0),
        Justificación: String(r.justification ?? '—')
      }
    }));
  }

  // 7. Cronograma y atrasos (Nuevo 1)
  if (kind === 'schedule_delays') {
    const taskRows: ReportRow[] = list('tasks')
      .filter(t => !['completed', 'cancelled'].includes(String(t.status_code)))
      .map(t => {
        const due = reportDay(t.due_date ?? t.due_at);
        const isOverdue = due && due < todayIso;
        const nextWeek = reportDay(new Date(now.getTime() + 7 * 86400000).toISOString());
        const isDueSoon = !isOverdue && due && due <= nextWeek;
        const situation = isOverdue ? 'Vencida' : isDueSoon ? 'Por vencer' : 'En plazo';
        return {
          id: 'task:' + t.id,
          projectId: String(t.project_id),
          day: due,
          cells: {
            Tipo: 'Tarea',
            Elemento: String(t.title),
            Proyecto: project(t.project_id),
            Responsable: profileName(t.responsible_id),
            'Fecha límite': due || 'Sin fecha',
            'Avance (%)': Number(t.progress ?? 0),
            Estado: String(t.status_code),
            Situación: situation
          }
        };
      });

    const projectRows: ReportRow[] = list('projects')
      .filter(p => !['completed', 'cancelled'].includes(String(p.status_code ?? 'active')))
      .map(p => {
        const plannedEnd = reportDay(p.planned_end_date);
        const isDelayed = plannedEnd && plannedEnd < todayIso;
        return {
          id: 'project:' + p.id,
          projectId: String(p.id),
          day: plannedEnd,
          cells: {
            Tipo: 'Proyecto',
            Elemento: String(p.name),
            Proyecto: String(p.name),
            Responsable: profileName(p.manager_id),
            'Fecha límite': plannedEnd || 'Sin fecha',
            'Avance (%)': Number(p.progress ?? 0),
            Estado: String(p.status_code ?? 'activo'),
            Situación: isDelayed ? 'Proyecto atrasado' : 'En plazo'
          }
        };
      });

    return [...taskRows, ...projectRows].sort((a, b) => {
      const sitA = a.cells.Situación === 'Vencida' || a.cells.Situación === 'Proyecto atrasado' ? 0 : a.cells.Situación === 'Por vencer' ? 1 : 2;
      const sitB = b.cells.Situación === 'Vencida' || b.cells.Situación === 'Proyecto atrasado' ? 0 : b.cells.Situación === 'Por vencer' ? 1 : 2;
      return sitA - sitB;
    });
  }

  // 8. Carga por responsable (Nuevo 2)
  if (kind === 'workload_assignee') {
    const members = list('members');
    const tasks = list('tasks');
    return members.map(m => {
      const assignedTasks = tasks.filter(t => t.responsible_id === m.id || t.responsible_id === m.user_id);
      const openTasks = assignedTasks.filter(t => !['completed', 'cancelled'].includes(String(t.status_code)));
      const overdueTasks = openTasks.filter(t => {
        const due = reportDay(t.due_date ?? t.due_at);
        return due && due < todayIso;
      });
      const completedTasks = assignedTasks.filter(t => t.status_code === 'completed');
      const avgProgress = openTasks.length
        ? Math.round(openTasks.reduce((sum, t) => sum + Number(t.progress ?? 0), 0) / openTasks.length)
        : 0;

      return {
        id: String(m.id),
        projectId: 'all',
        day: '',
        cells: {
          Responsable: profileName(m.id),
          Cargo: String(m.job_title ?? 'Colaborador'),
          'Tareas abiertas': openTasks.length,
          'Tareas vencidas': overdueTasks.length,
          'Avance promedio (%)': avgProgress,
          'Tareas completadas': completedTasks.length
        }
      };
    }).filter(r => Number(r.cells['Tareas abiertas']) > 0 || Number(r.cells['Tareas completadas']) > 0);
  }

  // 9. Compras con comprobante (Nuevo 3)
  if (kind === 'purchases_with_voucher') {
    return list('purchases')
      .filter(p => !p.legacy_without_voucher)
      .map(p => ({
        id: String(p.id),
        projectId: String(p.project_id),
        day: reportDay(p.voucher_issue_date ?? p.created_at),
        amount: Number(p.total_amount ?? 0),
        cells: {
          Compra: String(p.purchase_number ?? '—'),
          Proyecto: project(p.project_id),
          Proveedor: String(p.supplier_name ?? '—'),
          RUC: String(p.supplier_ruc ?? '—'),
          Comprobante: [p.voucher_type ? String(p.voucher_type).toUpperCase() : '', [p.voucher_series, p.voucher_number].filter(Boolean).join('-')].filter(Boolean).join(' ') || 'Sin comprobante',
          'Monto (S/)': Number(p.total_amount ?? 0),
          'Registrado por': profileName(p.created_by),
          Verificador: profileName(p.verified_by),
          Estado: String(p.status_code),
          'Fecha emisión': reportDay(p.voucher_issue_date),
          'Comprobante adjunto': p.voucher_file_path ? 'Sí' : 'No'
        }
      }));
  }

  // 10. Compras sin comprobante (históricas) (Nuevo 4)
  if (kind === 'purchases_legacy') {
    return list('purchases')
      .filter(p => !!p.legacy_without_voucher)
      .map(p => ({
        id: String(p.id),
        projectId: String(p.project_id),
        day: reportDay(p.created_at),
        amount: Number(p.total_amount ?? 0),
        cells: {
          Compra: String(p.purchase_number ?? '—'),
          Proyecto: project(p.project_id),
          Proveedor: String(p.supplier_name ?? '—'),
          'Monto (S/)': Number(p.total_amount ?? 0),
          'Registrado por': profileName(p.created_by),
          Estado: String(p.status_code),
          'Fecha registro': reportDay(p.created_at),
          Observaciones: String(p.observations ?? 'Compra histórica sin comprobante')
        }
      }));
  }

  // 11. Conciliación de materiales (Nuevo 5)
  if (kind === 'material_reconciliation') {
    return list('balances').map(b => {
      const req = list('requests').find(r => r.id === b.request_id);
      const reqNumber = String(b.request_number ?? req?.request_number ?? '—');
      const diff = Number(b.quantity_unjustified ?? 0);
      const uom = String(b.unit_of_measure ?? unit(b.material_id));
      return {
        id: String(b.request_item_id ?? b.id ?? `${b.request_id}:${b.material_id}`),
        projectId: String(b.project_id ?? req?.project_id ?? ''),
        day: reportDay(req?.created_at),
        cells: {
          Solicitud: reqNumber,
          Proyecto: project(b.project_id ?? req?.project_id),
          Material: String(b.material_name ?? name('materials', b.material_id)),
          Unidad: uom,
          Entregado: Number(b.quantity_delivered ?? 0),
          'Consumido verificado': Number(b.quantity_used_verified ?? b.quantity_used ?? 0),
          'Devuelto buen estado': Number(b.quantity_returned_good ?? 0),
          'Devuelto dañado': Number(b.quantity_returned_damaged ?? 0),
          'Diferencia pendiente': diff,
          'Estado conciliación': diff === 0 ? 'Cuadrado' : `Pendiente: ${diff} ${uom}`
        }
      };
    });
  }

  // 12. Retornables pendientes (Nuevo 6)
  if (kind === 'pending_returnables') {
    return list('balances')
      .filter(b => b.material_kind === 'returnable' && (Number(b.quantity_delivered ?? 0) - Number(b.quantity_returned ?? 0)) > 0)
      .map(b => {
        const req = list('requests').find(r => r.id === b.request_id);
        const needed = reportDay(req?.needed_at);
        const inUse = Number(b.quantity_delivered ?? 0) - Number(b.quantity_returned ?? 0);
        let daysLate = 0;
        if (needed && needed < todayIso) {
          const diffMs = new Date(todayIso).getTime() - new Date(needed).getTime();
          daysLate = Math.floor(diffMs / 86400000);
        }
        return {
          id: String(b.request_item_id ?? b.id ?? `${b.request_id}:${b.material_id}`),
          projectId: String(b.project_id ?? req?.project_id ?? ''),
          day: needed,
          cells: {
            Solicitud: String(b.request_number ?? req?.request_number ?? '—'),
            Proyecto: project(b.project_id ?? req?.project_id),
            Material: String(b.material_name ?? name('materials', b.material_id)),
            Unidad: String(b.unit_of_measure ?? unit(b.material_id)),
            'Cantidad en uso': inUse,
            'Custodio / Solicitante': profileName(req?.requested_by_member_id),
            'Fecha límite': needed || 'Sin fecha',
            'Días de atraso': daysLate > 0 ? daysLate : 0,
            Situación: daysLate > 0 ? `Vencido (${daysLate} d)` : 'En plazo'
          }
        };
      })
      .sort((a, b) => Number(b.cells['Días de atraso']) - Number(a.cells['Días de atraso']));
  }

  // 13. Auditoría de aprobaciones (Nuevo 7)
  if (kind === 'audit_approvals') {
    return list('audit_events').map(e => {
      const meta = typeof e.metadata === 'object' && e.metadata !== null ? (e.metadata as Record<string, unknown>) : {};
      return {
        id: String(e.id),
        projectId: String(meta.project_id ?? ''),
        day: reportDay(e.created_at),
        cells: {
          'Fecha / Hora': reportDay(e.created_at) + ' ' + (new Date(String(e.created_at)).toTimeString().slice(0, 5) || ''),
          Operación: String(e.action),
          Entidad: String(e.entity_type),
          'ID Referencia': String(e.entity_id).slice(0, 8),
          Actor: profileName(e.actor_id),
          'Estado anterior': String(e.from_status ?? '—'),
          'Nuevo estado': String(e.to_status ?? e.action),
          'Motivo / Observación': String(e.reason ?? meta.note ?? '—')
        }
      };
    });
  }

  return [];
}

export function reportCsv(rows: ReportRow[]) {
  if (!rows.length) return '';
  const keys = Object.keys(rows[0].cells);
  const escape = (v: unknown) => '"' + String(v ?? '').replace(/^[=+@\-\t\r]/, "'$&").replace(/"/g, '""') + '"';
  return '\uFEFF' + [keys.map(escape).join(','), ...rows.map(r => keys.map(k => escape(r.cells[k])).join(','))].join('\r\n');
}
