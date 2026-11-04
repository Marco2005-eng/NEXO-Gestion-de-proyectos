'use client';
import { useState } from 'react';
import { Dialog } from '@/features/workspace/components/dialog';
import { hasGrant, type Row, type WorkspaceData } from '@/features/workspace/domain/types';
import { mutateWorkspace } from '@/features/workspace/application/actions';
import { Icon } from '@/components/shared/icon';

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
  const [project, setProject] = useState(projects.some(p => p.id === projectId) ? projectId : String(projects[0]?.id ?? ''));
  const [warehouse, setWarehouse] = useState(String(editing?.warehouse_id ?? ''));
  const [query, setQuery] = useState('');
  const [material, setMaterial] = useState(String(editing?.material_id ?? ''));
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
      title={editing ? 'Actualizar ficha de material' : 'Registrar compra o material en almacén'}
      wide
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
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
              <h3>Destino e identificación</h3>
              <p>Selecciona el proyecto, almacén receptor y el material del catálogo (o crea uno nuevo).</p>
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
                        (w.project_id === project || (!w.project_id && hasGrant(data.grants, 'material.manage_stock', organizationId)))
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

              <label className="full">
                <span>Tipo de ingreso</span>
                <select name="operation" defaultValue="purchase">
                  <option value="purchase">Compra nueva — suma stock y registra inversión en presupuesto</option>
                  <option value="initial">Existencias iniciales — registra inventario inicial</option>
                </select>
              </label>
            </>
          )}

          <div className="form-section-header full">
            <span className="request-step">02</span>
            <div>
              <h3>Especificaciones y cantidades</h3>
              <p>Define las propiedades del ítem, unidades ingresadas, precio unitario y umbral de alerta.</p>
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
                <input
                  name="unit"
                  required={!chosen}
                  defaultValue={String(chosen?.unit_of_measure ?? '')}
                  key={'unit' + material}
                  disabled={!!chosen}
                  placeholder="Unidad, metro, caja…"
                  maxLength={40}
                />
              </label>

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

          <label className={!editing ? '' : 'full'}>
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

          {!editing && (
            <label>
              <span>Comprobante o referencia (opcional)</span>
              <input name="reference" maxLength={180} placeholder="Factura F001-..., guía u orden" />
            </label>
          )}

          <p className="form-help full">
            {editing
              ? 'Actualiza el nombre y el stock mínimo de alerta. El código SKU, unidad y clasificación se conservan para mantener la integridad del Kardex histórico.'
              : 'El importe de esta operación se imputa al presupuesto del proyecto seleccionado. Para compras formales con verificación documental (SoD), utiliza el módulo Compras.'}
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
            {busy ? 'Guardando…' : editing ? 'Guardar cambios' : 'Registrar ingreso'}
            <Icon name="check" size={17} />
          </button>
        </div>
      </form>
    </Dialog>
  );
}
