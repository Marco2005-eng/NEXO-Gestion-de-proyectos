'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Dialog } from '@/features/workspace/components/dialog';
import { hasGrant, type Row, type WorkspaceData } from '@/features/workspace/domain/types';
import { mutateWorkspace } from '@/features/workspace/application/actions';
import { Icon } from '@/components/shared/icon';
import { MaterialValuation } from './material-valuation';

export function MaterialEntry({
  data,
  organizationId,
  projectId,
  editing,
  onClose,
  onSaved,
}: {
  data: WorkspaceData;
  organizationId: string;
  projectId: string;
  editing?: Row;
  onClose: () => void;
  onSaved: (project: string) => void;
}) {
  const projects = data.projects.filter(
    p =>
      p.organization_id === organizationId &&
      hasGrant(data.grants, 'material.manage_stock', organizationId, String(p.id), p.area_id as string | null) &&
      hasGrant(data.grants, 'material.manage_catalog', organizationId, String(p.id), p.area_id as string | null)
  );
  const editingWarehouse = editing
    ? data.warehouses.find(w => w.id === editing.warehouse_id)
    : undefined;
  const editingProjectId = String(
    editing?.project_id ?? editingWarehouse?.project_id ?? ''
  );
  const initialProject =
    editingProjectId && projects.some(p => p.id === editingProjectId)
      ? editingProjectId
      : projects.some(p => p.id === projectId)
        ? projectId
        : String(projects[0]?.id ?? '');
  const [project, setProject] = useState(initialProject);
  const [warehouse, setWarehouse] = useState(String(editing?.warehouse_id ?? ''));
  const [query, setQuery] = useState('');
  const [editTab,setEditTab]=useState<'details'|'history'>('details');
  const [material, setMaterial] = useState(String(editing?.material_id ?? ''));
  const [unit, setUnit] = useState('');
  const [customUnit, setCustomUnit] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [token] = useState(() => crypto.randomUUID());

  const chosen = data.materials.find(m => m.id === material);
  const candidates = data.materials.filter(
    m =>
      m.organization_id === organizationId &&
      ['consumable', 'returnable'].includes(String(m.material_kind)) &&
      (String(m.name) + ' ' + m.sku).toLowerCase().includes(query.toLowerCase())
  );

  return (
    <Dialog
      title={editing ? 'Actualizar ficha de material' : 'Cargar stock inicial'}
      wide
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      {editing&&<div className="material-edit-tabs" role="group" aria-label="Actualizar material"><button type="button" className={'button small '+(editTab==='details'?'primary':'secondary')} aria-pressed={editTab==='details'} onClick={()=>setEditTab('details')}>Ficha del material</button><button type="button" className={'button small '+(editTab==='history'?'primary':'secondary')} aria-pressed={editTab==='history'} onClick={()=>setEditTab('history')}>Precios históricos / Excel</button></div>}
      <form
        hidden={!!editing&&editTab!=='details'}
        style={editing&&editTab!=='details'?{display:'none'}:undefined}
        className="editor-form"
        onSubmit={async e => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            const values = Object.fromEntries(new FormData(e.currentTarget));
            const digest = Array.from(
              new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))
            )
              .map(n => n.toString(16).padStart(2, '0'))
              .join('');
            const result = await mutateWorkspace('material.entry', {
              ...values,
              project_id: project,
              warehouse_id: warehouse || null,
              material_id: material,
              digest,
              operation: editing ? 'edit' : values.operation,
              ...(chosen && !editing
                ? {
                    sku: chosen.sku,
                    unit: chosen.unit_of_measure,
                    kind: chosen.material_kind,
                    name: chosen.name,
                  }
                : {}),
              minimum: values.minimum || 0,
            });
            if (result.ok) {
              onSaved(project);
              onClose();
            } else setError(result.message);
          } catch {
            setError('No se pudo registrar la operación. Revisa la conexión.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="form-grid">
          <div className="form-section-header full">
            <span className="request-step">01</span>
            <div>
              <h3>{editing ? 'Material seleccionado' : 'Destino e identificación'}</h3>
              <p>
                {editing
                  ? 'Datos base del ítem en inventario (protegidos para mantener la integridad del Kardex).'
                  : 'Selecciona el proyecto, almacén receptor y el material del catálogo (o crea uno nuevo).'}
              </p>
            </div>
          </div>

          <label className={editing ? 'full' : ''}>
            <span>
              Proyecto <span className="required">*</span>
            </span>
            <select
              value={project}
              disabled={!!editing || busy}
              required
              onChange={e => {
                setProject(e.target.value);
                setWarehouse('');
              }}
            >
              {projects.map(p => (
                <option key={String(p.id)} value={String(p.id)}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>

          {!editing && (
            <>
              <label>
                <span>Almacén de destino</span>
                <select value={warehouse} onChange={e => setWarehouse(e.target.value)}>
                  <option value="">Crear / usar almacén del proyecto</option>
                  {data.warehouses
                    .filter(
                      w =>
                        w.organization_id === organizationId &&
                        w.is_active !== false &&
                        w.project_id === project
                    )
                    .map(w => (
                      <option key={String(w.id)} value={String(w.id)}>
                        {w.name}
                      </option>
                    ))}
                </select>
              </label>

              <label>
                <span>Filtrar catálogo existente</span>
                <input
                  value={query}
                  placeholder="Buscar por nombre o SKU…"
                  onChange={e => setQuery(e.target.value)}
                />
              </label>

              <label>
                <span>Seleccionar material</span>
                <select value={material} onChange={e => setMaterial(e.target.value)}>
                  <option value="">+ Crear un material nuevo</option>
                  {candidates.map(m => (
                    <option key={String(m.id)} value={String(m.id)}>
                      {m.sku} · {m.name}
                    </option>
                  ))}
                </select>
              </label>

              <input type="hidden" name="operation" value="initial"/>
              <p className="form-help full">Carga las existencias con las que empieza el almacén. Las compras nuevas se registran desde Compras.</p>
            </>
          )}

          <div className="form-section-header full">
            <span className="request-step">02</span>
            <div>
              <h3>{editing ? 'Actualización y evidencia' : 'Especificaciones y cantidades'}</h3>
              <p>
                {editing
                  ? 'Actualiza nombre, stock mínimo o precio estándar e indica el motivo y respaldo.'
                  : 'Define las propiedades del ítem, unidades ingresadas, precio unitario y umbral de alerta.'}
              </p>
            </div>
          </div>

          <label>
            <span>
              Código / SKU <span className="required">*</span>
            </span>
            <input
              name="sku"
              required={!editing}
              maxLength={40}
              placeholder="Ej.: MAT-001"
              defaultValue={String(chosen?.sku ?? '')}
              key={'sku' + material}
              disabled={!!chosen || !!editing}
            />
          </label>

          <label>
            <span>
              Nombre del material <span className="required">*</span>
            </span>
            <input
              name="name"
              required
              maxLength={200}
              placeholder="Descripción técnica"
              defaultValue={String(chosen?.name ?? '')}
              key={'name' + material}
              disabled={!!chosen && !editing}
            />
          </label>

          {!editing && (
            <>
              <label>
                <span>
                  Unidad de medida <span className="required">*</span>
                </span>
                {chosen ? <input value={String(chosen.unit_of_measure ?? '')} disabled /> : (
                  <select name={unit === 'other' ? undefined : 'unit'} value={unit} required onChange={e => setUnit(e.target.value)}>
                    <option value="" disabled>Selecciona una unidad</option>
                    <option value="unidad">Unidad</option>
                    <option value="metro">Metro</option>
                    <option value="caja">Caja</option>
                    <option value="paquete">Paquete</option>
                    <option value="kilogramo">Kilogramo</option>
                    <option value="other">Otra…</option>
                  </select>
                )}
              </label>

              {!chosen && unit === 'other' && <label>
                <span>Otra unidad de medida <span className="required">*</span></span>
                <input name="unit" value={customUnit} onChange={e => setCustomUnit(e.target.value)} required pattern=".*\S.*" maxLength={40} placeholder="Ej.: litro, rollo, juego…" />
              </label>}

              <label>
                <span>Clasificación</span>
                <select
                  name="kind"
                  defaultValue={String(chosen?.material_kind ?? 'consumable')}
                  key={'kind' + material}
                  disabled={!!chosen}
                >
                  <option value="consumable">Consumible</option>
                  <option value="returnable">Equipo o herramienta retornable</option>
                </select>
              </label>

              <label>
                <span>
                  Cantidad ingresada <span className="required">*</span>
                </span>
                <input
                  name="quantity"
                  type="number"
                  min="0.0001"
                  max="1000000"
                  step="0.0001"
                  placeholder="0.00"
                  required
                />
              </label>

              <label>
                <span>
                  Precio unitario (S/) <span className="required">*</span>
                </span>
                <input
                  name="price"
                  type="number"
                  min="0"
                  max="1000000"
                  step="0.0001"
                  placeholder="0.00"
                  required
                  defaultValue={
                    chosen?.standard_cost === null || chosen?.standard_cost === undefined
                      ? undefined
                      : Number(chosen.standard_cost)
                  }
                  key={'price' + material}
                />
              </label>
            </>
          )}

          <label className={!editing ? '' : ''}>
            <span>Stock mínimo de alerta</span>
            <input
              name="minimum"
              type="number"
              min="0"
              max="1000000"
              step="0.0001"
              defaultValue={Number(chosen?.minimum_stock ?? 0)}
              key={'minimum' + material}
            />
          </label>

          {editing && (
            <>
              <label>
                <span>Precio unitario estándar (S/)</span>
                <input
                  name="price"
                  type="number"
                  min="0"
                  max="1000000"
                  step="0.0001"
                  placeholder="0.00"
                  defaultValue={
                    chosen?.standard_cost === null || chosen?.standard_cost === undefined
                      ? ''
                      : Number(chosen.standard_cost)
                  }
                  key={'edit-price' + material}
                />
              </label>

              <label className="full">
                <span>
                  Motivo o evidencia de actualización <span className="required">*</span>
                </span>
                <input
                  name="reason"
                  required
                  minLength={5}
                  maxLength={300}
                  placeholder="Ej.: Corrección de nombre o precio según factura F001-240"
                />
              </label>

              <label className="full">
                <span>Documento o referencia de respaldo (opcional)</span>
                <input
                  name="evidence_ref"
                  maxLength={180}
                  placeholder="N° de factura, guía de remisión, acta o enlace de sustento"
                />
              </label>
            </>
          )}

          {!editing && (
            <label>
              <span>Comprobante o referencia (opcional)</span>
              <input name="reference" maxLength={180} placeholder="Factura F001-..., guía u orden" />
            </label>
          )}

          {editing && (
            <div className="notice full" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
              <span>¿Necesitas modificar el <strong>stock físico</strong> o ingresar una <strong>compra</strong>? Hazlo con respaldo en:</span>
              <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Link className="button secondary small" href="/materiales/ajustes" onClick={onClose}>
                  Ajustes y traslados
                </Link>
                <Link className="button secondary small" href="/materiales/compras" onClick={onClose}>
                  Registrar compra
                </Link>
              </span>
            </div>
          )}

          <p className="form-help full">
            {editing
              ? 'El cambio de nombre, stock mínimo y precio estándar queda registrado en auditoría con tu motivo y referencia. El código SKU, unidad y clasificación se conservan para proteger el Kardex.'
              : 'Esta carga registra existencias iniciales. Para ingresar materiales de una compra, usa Compras y adjunta el comprobante.'}
          </p>

          {error && (
            <p className="form-error full" role="alert" style={{ margin: 0 }}>
              {error}
            </p>
          )}
        </div>

        <div className="dialog-footer">
          <button type="button" className="button secondary" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button className="button primary" disabled={busy || !project || !data.connected}>
            {busy ? 'Guardando…' : editing ? 'Guardar cambios' : 'Guardar stock inicial'}
            <Icon name="check" size={17} />
          </button>
        </div>
      </form>
      {editing && chosen && editTab==='history' && <MaterialValuation data={data} projectId={project} sku={String(chosen.sku)}/>}
    </Dialog>
  );
}
