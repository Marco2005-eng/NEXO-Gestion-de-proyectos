'use client';
import {useEffect, useState} from 'react';
import {ProjectBudget} from '@/features/materials/components/project-budget';
import {Icon} from '@/components/shared/icon';
import {hasGrant, type Row, type WorkspaceData} from '@/features/workspace/domain/types';
import {Pagination} from '@/features/workspace/components/pagination';
import {label, money} from '@/features/workspace/components/labels';
import {loadReport} from './application/load-report';
import {buildReport, reportCsv, type ReportKind} from './domain/report-rows';
import type {ReportExport} from './domain/export-report';

type ReportGroupId = 'budget' | 'projects' | 'materials' | 'audit';

const reportGroups: {
  id: ReportGroupId;
  title: string;
  subtitle: string;
  icon: 'approvals' | 'tasks' | 'materials' | 'reports';
  items: [ReportKind, string][];
}[] = [
  {
    id: 'budget',
    title: 'Presupuesto y compras',
    subtitle: 'Inversión, saldo y comprobantes',
    icon: 'approvals',
    items: [
      ['investment', 'Inversión y presupuesto'],
      ['purchases_with_voucher', 'Compras con comprobante'],
      ['purchases_legacy', 'Compras sin comprobante']
    ]
  },
  {
    id: 'projects',
    title: 'Proyectos y tareas',
    subtitle: 'Avances, plazos, atrasos y carga',
    icon: 'tasks',
    items: [
      ['tasks', 'Avances y plazos'],
      ['schedule_delays', 'Cronograma y atrasos'],
      ['workload_assignee', 'Carga por responsable']
    ]
  },
  {
    id: 'materials',
    title: 'Inventario y materiales',
    subtitle: 'Stock, kardex, entregas y retornables',
    icon: 'materials',
    items: [
      ['inventory', 'Inventario actual'],
      ['movements', 'Movimientos (Kardex)'],
      ['costs', 'Materiales entregados'],
      ['requests', 'Solicitudes'],
      ['material_reconciliation', 'Conciliación'],
      ['pending_returnables', 'Retornables pendientes']
    ]
  },
  {
    id: 'audit',
    title: 'Auditoría',
    subtitle: 'Trazabilidad de aprobaciones y rechazos',
    icon: 'reports',
    items: [['audit_approvals', 'Auditoría de aprobaciones']]
  }
];

const kinds: [ReportKind, string][] = reportGroups.flatMap(g => g.items);

const descriptions: Record<ReportKind, string> = {
  investment: 'Inversión registrada por ingreso, con el precio histórico de cada compra. El período filtra la fecha del ingreso. El balance de presupuesto muestra el acumulado completo del proyecto.',
  movements: 'Las reservas y liberaciones se muestran separadas de las entradas y salidas físicas. Cada cantidad conserva su unidad.',
  costs: 'Costo de materiales entregados, usando el precio guardado en cada solicitud. No incluye pagos, servicios ni mano de obra.',
  tasks: 'El porcentaje corresponde al avance validado. El período filtra la fecha límite de cada tarea.',
  inventory: 'Existencias actuales; el valor usa el costo actual del inventario y no representa un gasto pagado.',
  requests: 'El período filtra la fecha de creación del pedido. Los montos solicitados no son gastos ejecutados.',
  schedule_delays: 'Identifica tareas vencidas, próximas a vencer en los siguientes 7 días y proyectos cuya fecha fin estimada ya ha pasado.',
  workload_assignee: 'Distribución de carga laboral por colaborador del equipo: total de tareas abiertas, avance promedio y tareas vencidas.',
  purchases_with_voucher: 'Listado oficial de compras con comprobante fiscal validado, número de serie, RUC y usuario aprobador.',
  purchases_legacy: 'Compras históricas registradas sin comprobante de pago digital.',
  material_reconciliation: 'Conciliación formal por solicitud: verifica que entregado = consumido + devuelto + merma aprobada. Indica diferencias pendientes.',
  pending_returnables: 'Herramientas y equipos clasificados como retornables que se encuentran actualmente en obra o en uso.',
  audit_approvals: 'Registro cronológico append-only de todas las decisiones administrativas, técnicas y de almacén con su motivo y actor responsable.'
};

export function ReportWorkspace({
  data,
  organizationId,
  projectId,
  onProjectChange
}: {
  data: WorkspaceData;
  organizationId: string;
  projectId: string;
  onProjectChange: (id: string) => void;
}) {
  const [kind, setKind] = useState<ReportKind>('investment');
  const [source, setSource] = useState<Record<string, Row[]>>({});
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [exporting,setExporting]=useState<'xlsx'|'pdf'|null>(null);
  const [exportError,setExportError]=useState('');

  const [query, setQuery] = useState('');
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('');
  const [state, setState] = useState('all');
  const [size, setSize] = useState(10);
  const [requestedPage, setPage] = useState(1);

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    setError('');
    setSource({});
    if (!data.connected) {
      setSource({
        projects: data.projects.filter(p => p.organization_id === organizationId),
        tasks: data.tasks,
        requests: data.requests,
        items: data.requestItems,
        inventory: data.inventory,
        materials: data.materials,
        warehouses: data.warehouses,
        movements: [],
        purchases: [],
        balances: [],
        audit_events: [],
        profiles: data.profiles,
        members: data.members.filter(m => m.organization_id === organizationId)
      });
      setBusy(false);
      return;
    }
    loadReport(organizationId)
      .then(result => {
        if (!cancelled) setSource(result);
      })
      .catch(e => {
        if (!cancelled) setError(e.message || 'No pudimos cargar todos los datos.');
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [organizationId, data.connected, reload, data]);

  useEffect(() => setPage(1), [kind, query, from, until, state, projectId]);

  const invalidDates = !!from && !!until && from > until;

  const rows = buildReport(kind, source).filter(r => {
    const matchesProject = projectId === 'all' || r.projectId === 'all' || r.projectId === projectId;
    const matchesQuery = Object.values(r.cells).join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase());
    const matchesDate =
      ['inventory', 'workload_assignee'].includes(kind) ||
      ((!from || r.day >= from) && (!until || (!!r.day && r.day <= until)));
    const rowState = String(r.cells.Movimiento ?? r.cells.Estado ?? r.cells.Situación ?? '');
    const matchesState = state === 'all' || rowState === state;
    return matchesProject && matchesQuery && matchesDate && matchesState;
  });

  const page = Math.min(requestedPage, Math.max(1, Math.ceil(rows.length / size)));
  const headers = Object.keys(rows[0]?.cells ?? {});
  const total = rows.reduce((sum, r) => sum + (r.amount ?? 0), 0);
  const unknown = rows.filter(r => ['costs', 'investment'].includes(kind) && r.amount === undefined).length;

  const projects = source.projects ?? [];
  const exportAllowed =
    rows.length > 0 &&
    !busy &&
    !error &&
    !invalidDates &&
    rows.every(r =>
      r.projectId === 'all' || !r.projectId
        ? hasGrant(data.grants, 'report.export', organizationId)
        : hasGrant(
            data.grants,
            'report.export',
            organizationId,
            r.projectId,
            projects.find(p => p.id === r.projectId)?.area_id as string | null
          )
    );

  const states = Array.from(
    new Set(buildReport(kind, source).map(r => String(r.cells.Movimiento ?? r.cells.Estado ?? r.cells.Situación ?? '')))
  ).filter(Boolean);

  function download() {
    if (!exportAllowed) return;
    const url = URL.createObjectURL(new Blob([reportCsv(rows)], {type: 'text/csv;charset=utf-8'}));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nexo-' + kind + '-' + new Date().toISOString().slice(0, 10) + '.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function downloadDocument(format:'xlsx'|'pdf') {
    if(!exportAllowed||exporting)return;
    setExporting(format);setExportError('');
    try {
      const generatedAt=new Date();
      const context:ReportExport={
        title:kinds.find(([id])=>id===kind)?.[1]??kind,
        organization:String(data.organizations.find(org=>org.id===organizationId)?.name??'Organización'),
        project:projectId==='all'?'Todos los proyectos':String(projects.find(project=>project.id===projectId)?.name??'Proyecto'),
        filters:[['inventory','workload_assignee'].includes(kind)?'Existencias / carga actual':`Desde: ${from||'Sin límite'} · Hasta: ${until||'Sin límite'}`,`Estado: ${state==='all'?'Todos':label(state)}`,query?`Búsqueda: ${query}`:''].filter(Boolean).join(' · '),
        description:descriptions[kind],generatedAt,rows
      };
      const {reportWorkbook,reportPdf}=await import('./domain/export-report');
      const filename='nexo-'+kind+'-'+generatedAt.toLocaleDateString('en-CA',{timeZone:'America/Lima'});
      if(format==='pdf') (await reportPdf(context)).save(filename+'.pdf');
      else {
        const book=await reportWorkbook(context);
        const buffer=await book.xlsx.writeBuffer();
        const url=URL.createObjectURL(new Blob([new Uint8Array(buffer)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
        const link=document.createElement('a');link.href=url;link.download=filename+'.xlsx';link.click();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
      }
    } catch {setExportError('No se pudo generar el archivo. Intenta exportarlo nuevamente.');}
    finally {setExporting(null);}
  }

  const activeGroup = reportGroups.find(g => g.items.some(([id]) => id === kind)) ?? reportGroups[0];

  return (
    <section className="reports-workspace">
      <div className="reports-categories" style={{gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))'}}>
        {reportGroups.map(group => {
          const isGroupActive = group.id === activeGroup.id;
          return (
            <button
              key={group.id}
              className={isGroupActive ? 'report-category active' : 'report-category'}
              aria-pressed={isGroupActive}
              onClick={() => {
                if (!isGroupActive) {
                  setKind(group.items[0][0]);
                  setState('all');
                }
              }}
            >
              <Icon name={group.icon} />
              <strong>{group.title}</strong>
              <span>{group.subtitle}</span>
            </button>
          );
        })}
      </div>

      {activeGroup.items.length > 1 && (
        <div className="task-scope-switch" role="tablist" aria-label={`Reportes de ${activeGroup.title}`}>
          {activeGroup.items.map(([id, title]) => (
            <button
              key={id}
              role="tab"
              aria-selected={kind === id}
              className={kind === id ? 'button primary small' : 'button secondary small'}
              onClick={() => {
                setKind(id);
                setState('all');
              }}
            >
              {title}
            </button>
          ))}
        </div>
      )}

      {kind === 'investment' && (
        <ProjectBudget
          data={data}
          organizationId={organizationId}
          projectId={projectId}
          onProjectChange={onProjectChange}
        />
      )}

      <div className="panel reports-filters">
        <label>
          Proyecto
          <select value={projectId} onChange={e => onProjectChange(e.target.value)}>
            <option value="all">Todos los proyectos</option>
            {projects.map(p => (
              <option key={String(p.id)} value={String(p.id)}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {!['inventory', 'workload_assignee'].includes(kind) && (
          <>
            <label>
              Desde
              <input type="date" value={from} onChange={e => setFrom(e.target.value)} />
            </label>
            <label>
              Hasta
              <input type="date" value={until} min={from || undefined} onChange={e => setUntil(e.target.value)} />
            </label>
          </>
        )}
        {states.length > 0 && (
          <label>
            {kind === 'movements' ? 'Movimiento' : kind === 'schedule_delays' || kind === 'pending_returnables' ? 'Situación' : 'Estado'}
            <select value={state} onChange={e => setState(e.target.value)}>
              <option value="all">Todos</option>
              {states.map(s => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          className="button secondary"
          onClick={() => {
            setQuery('');
            setFrom('');
            setUntil('');
            setState('all');
          }}
        >
          Limpiar filtros
        </button>
      </div>

      {invalidDates && <p className="notice" role="alert">La fecha inicial debe ser anterior o igual a la fecha final.</p>}

      <div className="reports-description">
        <h2>{kinds.find(k => k[0] === kind)?.[1]}</h2>
        <p className="muted">{descriptions[kind]}</p>
      </div>

      {!busy && !error && !invalidDates && (
        <div className="reports-metrics">
          <div className="panel">
            <span>Registros filtrados</span>
            <strong>{rows.length}</strong>
          </div>
          {['investment', 'costs', 'inventory', 'requests', 'purchases_with_voucher', 'purchases_legacy'].includes(kind) && (
            <div className="panel">
              <span>
                {kind === 'investment'
                  ? 'Inversión del período'
                  : kind === 'costs'
                  ? 'Costo de entregas'
                  : kind === 'inventory'
                  ? 'Valor del inventario'
                  : kind === 'requests'
                  ? 'Monto solicitado'
                  : 'Total compras'}
              </span>
              <strong>{money(total)}</strong>
              {unknown > 0 && <small>{unknown} registros sin costo histórico, excluidos del total</small>}
            </div>
          )}
          {kind === 'tasks' && (
            <>
              <div className="panel">
                <span>Avance validado promedio</span>
                <strong>{rows.length ? Math.round(rows.reduce((n, r) => n + Number(r.cells['Avance validado (%)']), 0) / rows.length) : 0}%</strong>
              </div>
              <div className="panel">
                <span>Tareas vencidas</span>
                <strong>{rows.filter(r => r.cells.Situación === 'Vencida').length}</strong>
              </div>
            </>
          )}
          {kind === 'schedule_delays' && (
            <>
              <div className="panel">
                <span>Vencidas / retrasadas</span>
                <strong>{rows.filter(r => r.cells.Situación === 'Vencida' || r.cells.Situación === 'Proyecto atrasado').length}</strong>
              </div>
              <div className="panel">
                <span>Próximas a vencer</span>
                <strong>{rows.filter(r => r.cells.Situación === 'Por vencer').length}</strong>
              </div>
            </>
          )}
          {kind === 'workload_assignee' && (
            <>
              <div className="panel">
                <span>Colaboradores asignados</span>
                <strong>{rows.length}</strong>
              </div>
              <div className="panel">
                <span>Tareas abiertas totales</span>
                <strong>{rows.reduce((sum, r) => sum + Number(r.cells['Tareas abiertas'] ?? 0), 0)}</strong>
              </div>
            </>
          )}
          {kind === 'material_reconciliation' && (
            <div className="panel">
              <span>Con diferencia pendiente</span>
              <strong>{rows.filter(r => r.cells['Estado conciliación'] !== 'Cuadrado').length}</strong>
            </div>
          )}
          {kind === 'pending_returnables' && (
            <div className="panel">
              <span>Retornables vencidos</span>
              <strong>{rows.filter(r => Number(r.cells['Días de atraso']) > 0).length}</strong>
            </div>
          )}
        </div>
      )}

      <div className="toolbar">
        <label className="search-field">
          <Icon name="search" size={18} />
          <input
            value={query}
            placeholder="Buscar en el reporte…"
            aria-label="Buscar en el reporte"
            onChange={e => setQuery(e.target.value)}
          />
        </label>
        <div className="toolbar-end">
          <button className="button secondary" disabled={busy} onClick={() => setReload(n => n + 1)}>
            Actualizar datos
          </button>
          <button className="button primary" disabled={!exportAllowed||!!exporting} onClick={()=>downloadDocument('xlsx')}><Icon name="download" size={17}/>{exporting==='xlsx'?'Generando Excel…':'Exportar Excel'}</button>
          <button className="button secondary" disabled={!exportAllowed||!!exporting} onClick={()=>downloadDocument('pdf')}><Icon name="download" size={17}/>{exporting==='pdf'?'Generando PDF…':'Exportar PDF'}</button>
          <button className="button secondary" disabled={!exportAllowed||!!exporting} onClick={download}>
            <Icon name="download" size={17} />
            Exportar CSV
          </button>
        </div>
      </div>

      {exportError&&<p className="notice" role="alert">{exportError}</p>}
      {exporting&&<p role="status" className="form-help">Preparando todas las filas del reporte filtrado…</p>}
      {!data.connected && <p className="notice">Vista previa. Los movimientos reales se consultan al iniciar sesión.</p>}

      <div className="panel table-panel">
        {busy ? (
          <div className="empty-state" role="status">
            Cargando reporte completo…
          </div>
        ) : error ? (
          <div className="empty-state" role="alert">
            <h3>Reporte no disponible</h3>
            <p>{error}</p>
          </div>
        ) : invalidDates ? (
          <div className="empty-state">Corrige el período para consultar el reporte.</div>
        ) : rows.length ? (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    {headers.map(h => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice((page - 1) * size, page * size).map(r => (
                    <tr key={r.id}>
                      {headers.map(h => (
                        <td key={h}>
                          {h === 'Estado' || h === 'Prioridad' || h === 'Situación' ? (
                            <span className={'status status-' + String(r.cells[h]).replace(/\s+/g, '-').toLowerCase()}>
                              {label(r.cells[h])}
                            </span>
                          ) : (
                            r.cells[h]
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              total={rows.length}
              page={page}
              pageSize={size}
              onPage={setPage}
              onPageSize={n => {
                setSize(n);
                setPage(1);
              }}
            />
          </>
        ) : (
          <div className="empty-state">
            <Icon name="reports" size={30} />
            <h3>No hay registros para estos filtros</h3>
            <p>Selecciona otro proyecto o período. Los reportes se alimentan de las operaciones registradas.</p>
          </div>
        )}
      </div>
    </section>
  );
}
