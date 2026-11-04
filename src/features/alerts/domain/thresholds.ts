/**
 * Constantes y umbrales configurables del motor de alertas tempranas de Nexo.
 * Cualquier ajuste de políticas de alerta o límites de tiempo se calibra aquí.
 */
export const ALERT_THRESHOLDS = {
  /** Días previos al vencimiento de una tarea para emitir advertencia */
  TASK_DUE_SOON_DAYS: 3,
  /** Horas máximas que una entrega puede esperar revisión antes de alertar */
  TASK_REVIEW_STALE_HOURS: 48,
  /** Horas máximas que una compra puede esperar verificación antes de alertar */
  PURCHASE_PENDING_HOURS: 48,
  /** Días máximos de una reserva en almacén sin ser despachada */
  RESERVATION_STALE_DAYS: 7,
  /** Umbrales porcentuales de ejecución presupuestaria */
  BUDGET_WARNING_PERCENT: 80,
  BUDGET_DANGER_PERCENT: 90,
  BUDGET_CRITICAL_PERCENT: 100,
  /** Tiempo estándar por defecto al silenciar una alerta activa */
  DEFAULT_SNOOZE_HOURS: 24,
} as const;

export type AlertSeverity = 'critical' | 'warning' | 'info';

export type AlertRuleCode =
  | 'task_due_soon'
  | 'task_overdue'
  | 'task_in_review_stale'
  | 'budget_threshold'
  | 'stock_low'
  | 'reservation_stale'
  | 'returnable_overdue'
  | 'purchase_pending';

export interface SystemAlert {
  alert_key: string;
  rule_code: AlertRuleCode | string;
  severity: AlertSeverity;
  title: string;
  message: string;
  entity_type: string;
  entity_id: string;
  project_id: string | null;
  project_name: string | null;
  link: string;
  created_at: string;
}
