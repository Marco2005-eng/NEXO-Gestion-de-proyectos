'use client';
import Link from 'next/link';
import type { Row, WorkspaceData } from '@/features/workspace/domain/types';
import { requestGuidance, requestStages, type RequestAction } from '../domain/request-guidance';

export function RequestNextStep({ request, data, compact = false, onAction }: {
  request: Row; data: WorkspaceData; compact?: boolean; onAction: (action: RequestAction | 'details') => void;
}) {
  const guide = requestGuidance(request, data);
  const main = guide.actions.find(action => action.id !== 'cancel');
  const rest = guide.actions.filter(action => action !== main);
  const actionButton = (action: typeof main, primary = false) => !action ? null : action.id === 'returns'
    ? <Link key={action.id} className={'button '+(primary?'primary':'secondary')+' small'} href={data.connected ? '/materiales/devoluciones' : '/vista-previa?modulo=materiales/devoluciones'}>Verificar devolución</Link>
    : <button type="button" key={action.id} className={'button ' + (primary ? 'primary' : action.id === 'cancel' || action.id === 'reject' ? 'danger' : 'secondary') + (compact ? ' small' : '')} onClick={() => onAction(action.id)}>{action.label}</button>;
  if (compact) return <div className="request-next-compact">{actionButton(main, true)}{!main && <span className="form-help">{guide.terminal ? 'Finalizado' : 'En espera'}</span>}<button className="button secondary small" type="button" onClick={() => onAction('details')}>Ver detalle</button></div>;
  return <section className="workflow-next" aria-label="Siguiente paso de la solicitud">
    <ol className="workflow-steps">{requestStages.map((stage, index) => <li key={stage} aria-current={!guide.terminal && index === guide.stage ? 'step' : undefined} className={index < guide.stage ? 'is-done' : index === guide.stage ? 'is-current' : ''}><span>{index < guide.stage ? '\u2713' : index + 1}</span>{stage}</li>)}</ol>
    <div className="workflow-next-body"><div><h3>{guide.terminal ? 'Pedido finalizado' : 'Siguiente paso'}</h3><p>{guide.message}</p></div>{main && actionButton(main, true)}</div>
    {rest.length > 0 && <details className="workflow-options"><summary>Otras acciones</summary><div className="action-row">{rest.map(action => actionButton(action))}</div></details>}
  </section>;
}
