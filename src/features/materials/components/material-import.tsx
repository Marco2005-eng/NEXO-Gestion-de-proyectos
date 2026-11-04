'use client';
import { useMemo, useState } from 'react';
import { Dialog } from '@/features/workspace/components/dialog';
import { hasGrant, type WorkspaceData } from '@/features/workspace/domain/types';
import { mutateWorkspace } from '@/features/workspace/application/actions';
import {
  captions,
  detectMapping,
  importFields,
  validateImport,
  type Mapping,
} from '../domain/import';

type Sheet = { name: string; matrix: unknown[][] };

export function MaterialImport({
  data,
  organizationId,
  projectId,
  onClose,
  onImported,
}: {
  data: WorkspaceData;
  organizationId: string;
  projectId: string;
  onClose: () => void;
  onImported: () => void;
}) {
  const projects = data.projects.filter(
    (p) =>
      p.organization_id === organizationId &&
      hasGrant(data.grants, 'material.manage_stock', organizationId, String(p.id), p.area_id as string | null) &&
      hasGrant(data.grants, 'material.manage_catalog', organizationId, String(p.id), p.area_id as string | null)
  );
  const [project, setProject] = useState(
    projects.some((p) => p.id === projectId) ? projectId : String(projects[0]?.id ?? '')
  );
  const [warehouse, setWarehouse] = useState('');
  const [mode, setMode] = useState('initial');
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [sheet, setSheet] = useState(0);
  const [header, setHeader] = useState(1);
  const [mapping, setMapping] = useState<Mapping>(detectMapping([]));
  const [filename, setFilename] = useState('');
  const [digest, setDigest] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const matrix = sheets[sheet]?.matrix ?? [];
  const headers = matrix[header - 1] ?? [];
  const preview = useMemo(() => validateImport(matrix.slice(header), mapping), [matrix, header, mapping]);

  function chooseSheet(index: number, row = 1) {
    setSheet(index);
    setHeader(row);
    setMapping(detectMapping(sheets[index]?.matrix[row - 1] ?? []));
    setError('');
  }

  async function read(file: File) {
    setBusy(true);
    setError('');
    setSheets([]);
    setDigest('');
    try {
      if (!file.name.toLowerCase().endsWith('.xlsx')) {
        throw new Error('Guarda tu Excel como .xlsx antes de cargarlo.');
      }
      if (file.size > 10 * 1024 * 1024) {
        throw new Error('El archivo debe pesar hasta 10 MB.');
      }
      const buffer = await file.arrayBuffer();
      const ExcelJS = await import('exceljs');
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(buffer);
      const parsed: Sheet[] = [];
      book.eachSheet((ws) => {
        if (ws.name.toLowerCase() === 'instrucciones') return;
        if (ws.rowCount > 1020 || ws.columnCount > 100) {
          throw new Error('La hoja supera 1 000 materiales o 100 columnas. Divide el archivo.');
        }
        const sheetMatrix: unknown[][] = [];
        for (let r = 1; r <= ws.rowCount; r++) {
          const row: unknown[] = [];
          for (let c = 1; c <= ws.columnCount; c++) {
            const value = ws.getCell(r, c).value;
            if (value && typeof value === 'object') {
              if ('formula' in value || 'sharedFormula' in value) {
                throw new Error('Hay fórmulas. Copia y pega como valores antes de importar.');
              }
              row.push(
                'richText' in value
                  ? value.richText.map((t) => t.text).join('')
                  : 'text' in value
                  ? value.text
                  : String(value)
              );
            } else {
              row.push(value ?? '');
            }
          }
          sheetMatrix.push(row);
        }
        parsed.push({ name: ws.name, matrix: sheetMatrix });
      });
      if (!parsed.length) throw new Error('El libro no tiene hojas de datos.');
      setSheets(parsed);
      setSheet(0);
      setHeader(1);
      setMapping(detectMapping(parsed[0].matrix[0] ?? []));
      setFilename(file.name);
      setDigest(
        Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)))
          .map((v) => v.toString(16).padStart(2, '0'))
          .join('')
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo leer el Excel.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Importar materiales desde Excel"
      wide
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        className="editor-form material-import-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (preview.errors.length || !digest) return;
          setBusy(true);
          setError('');
          try {
            const result = await mutateWorkspace('material.import', {
              project_id: project,
              warehouse_id: warehouse || null,
              mode,
              file_name: filename,
              file_digest: digest,
              rows: preview.rows,
            });
            if (result.ok) {
              onImported();
              onClose();
            } else {
              setError(result.message);
            }
          } catch {
            setError('No se pudo contactar con el servidor.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="form-grid">
          {/* SECCIÓN 1: Destino y tipo de carga */}
          <div className="form-section full">
            <div className="form-section-header">
              <h4>1. Destino y modalidad de ingreso</h4>
              <p>Elige el proyecto, el almacén receptor y si es inventario inicial o una compra adicional.</p>
            </div>
            <div className="form-grid-2">
              <label>
                Proyecto <span className="req">*</span>
                <select
                  required
                  value={project}
                  onChange={(e) => {
                    setProject(e.target.value);
                    setWarehouse('');
                  }}
                >
                  <option value="">Seleccionar</option>
                  {projects.map((p) => (
                    <option key={String(p.id)} value={String(p.id)}>
                      {String(p.name)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Almacén de destino
                <select value={warehouse} onChange={(e) => setWarehouse(e.target.value)}>
                  <option value="">Crear / usar almacén principal del proyecto</option>
                  {data.warehouses
                    .filter(
                      (w) =>
                        w.organization_id === organizationId &&
                        w.is_active !== false &&
                        (w.project_id === project ||
                          (!w.project_id && hasGrant(data.grants, 'material.manage_stock', organizationId)))
                    )
                    .map((w) => (
                      <option key={String(w.id)} value={String(w.id)}>
                        {String(w.name)}
                      </option>
                    ))}
                </select>
              </label>

              <label className="full">
                Operación <span className="req">*</span>
                <select value={mode} onChange={(e) => setMode(e.target.value)}>
                  <option value="initial">Registrar existencias iniciales (Carga inicial)</option>
                  <option value="purchase">Agregar una nueva compra / ingreso a almacén</option>
                </select>
                <small className="form-help">
                  La carga inicial solo admite materiales sin movimientos previos en ese almacén. Un ingreso suma
                  cantidades al stock físico. Cada archivo se importa una sola vez por almacén.
                </small>
              </label>
            </div>
          </div>

          {/* SECCIÓN 2: Plantilla Nexo o Excel propio */}
          <div className="form-section full">
            <div className="form-section-header">
              <h4>2. Plantilla oficial o tu propio archivo Excel</h4>
              <p>
                Puedes descargar nuestra plantilla lista (se mapea sola al instante) o subir cualquier Excel (
                <code>.xlsx</code>) propio y relacionar sus columnas aquí mismo.
              </p>
            </div>

            <div className="row-actions" style={{ gap: 10, flexWrap: 'wrap', marginBottom: 4 }}>
              <a className="button secondary small" href="/plantillas/materiales.xlsx" download>
                Descargar plantilla con ejemplos (.xlsx)
              </a>
              <a className="button ghost small" href="/plantillas/plantilla_materiales_vacia.xlsx" download>
                Descargar plantilla vacía (.xlsx)
              </a>
            </div>

            <div className="form-item-card">
              <small className="form-help" style={{ display: 'block', marginBottom: 6 }}>
                <strong>Columnas reconocidas automáticamente:</strong>
              </small>
              <div className="chips" style={{ gap: 6 }}>
                <span className="badge emerald">Código / SKU *</span>
                <span className="badge emerald">Material / Descripción *</span>
                <span className="badge emerald">Unidad *</span>
                <span className="badge emerald">Cantidad *</span>
                <span className="badge emerald">Precio unitario (S/) *</span>
                <span className="badge">Stock mínimo (opcional)</span>
                <span className="badge">Tipo: consumible o retornable (opcional)</span>
              </div>
            </div>

            <label className="full">
              Seleccionar archivo Excel (.xlsx, hasta 10 MB) <span className="req">*</span>
              <input
                type="file"
                accept=".xlsx"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void read(file);
                  e.target.value = '';
                }}
              />
            </label>

            {filename && !!sheets.length && (
              <p className="form-help full">
                Archivo cargado correctamente: <strong>{filename}</strong>
              </p>
            )}
          </div>

          {/* SECCIÓN 3: Mapeo de columnas (si ya subió un Excel) */}
          {!!sheets.length && (
            <div className="form-section full">
              <div className="form-section-header">
                <h4>3. Relación de columnas del Excel</h4>
                <p>
                  Nexo detectó tus encabezados automáticamente. Si tu Excel usa otros nombres de columna, ajústalos
                  aquí.
                </p>
              </div>
              <div className="form-grid-2">
                <label>
                  Hoja del libro
                  <select value={sheet} onChange={(e) => chooseSheet(Number(e.target.value))}>
                    {sheets.map((s, i) => (
                      <option key={i} value={i}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Fila donde están los encabezados
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={header}
                    onChange={(e) =>
                      chooseSheet(sheet, Math.max(1, Math.min(20, Number(e.target.value))))
                    }
                  />
                </label>

                {importFields.map((f) => {
                  const isOptional = ['minimum', 'kind'].includes(f);
                  return (
                    <label key={f}>
                      {captions[f]} {isOptional ? '(opcional)' : <span className="req">*</span>}
                      <select
                        value={mapping[f]}
                        onChange={(e) => setMapping({ ...mapping, [f]: Number(e.target.value) })}
                      >
                        <option value={-1}>Sin columna</option>
                        {headers.map((h, i) => (
                          <option key={i} value={i}>
                            {String(h || 'Columna ' + (i + 1))}
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* SECCIÓN 4: Vista previa */}
        {!!sheets.length && (
          <section className="material-import-preview" style={{ padding: '0 24px 16px' }}>
            <div className="section-head" style={{ marginBottom: 8 }}>
              <div>
                <h3>Vista previa · {preview.rows.length} materiales válidos</h3>
                <p className="muted">
                  Valor total del ingreso:{' '}
                  <strong>
                    S/ {preview.rows.reduce((n, r) => n + r.quantity * r.price, 0).toFixed(2)}
                  </strong>
                  .{' '}
                  {mode === 'initial'
                    ? 'Se registrará como saldo inicial.'
                    : 'Las cantidades se sumarán a las existencias actuales.'}
                </p>
              </div>
            </div>

            {preview.errors.length > 0 && (
              <div role="alert" className="form-error" style={{ marginBottom: 12 }}>
                {preview.errors.slice(0, 10).map((err) => (
                  <p key={err}>{err}</p>
                ))}
                {preview.errors.length > 10 && <p>Y {preview.errors.length - 10} errores más.</p>}
              </div>
            )}

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Material</th>
                    <th>Unidad</th>
                    <th>Cantidad</th>
                    <th>Precio (S/)</th>
                    <th>Mínimo</th>
                    <th>Tipo</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.slice(0, 20).map((r) => (
                    <tr key={r.sku}>
                      <td>
                        <strong>{r.sku}</strong>
                      </td>
                      <td>{r.name}</td>
                      <td>{r.unit}</td>
                      <td>{r.quantity}</td>
                      <td>S/ {r.price.toFixed(2)}</td>
                      <td>{r.minimum}</td>
                      <td>
                        <span className={`badge ${r.kind === 'returnable' ? 'amber' : 'emerald'}`}>
                          {r.kind === 'returnable' ? 'Retornable' : 'Consumible'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {preview.rows.length > 20 && (
              <p className="form-help" style={{ marginTop: 8 }}>
                Mostrando las primeras 20 filas. Se importarán las {preview.rows.length} filas válidas.
              </p>
            )}
          </section>
        )}

        {error && (
          <p role="alert" className="form-error material-import-error" style={{ margin: '0 24px 12px' }}>
            {error}
          </p>
        )}

        <div className="dialog-footer">
          <button type="button" className="button secondary" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button
            className="button primary"
            disabled={
              busy ||
              !project ||
              !data.connected ||
              !digest ||
              !!preview.errors.length ||
              !preview.rows.length
            }
          >
            {busy ? 'Procesando…' : `Importar ${preview.rows.length} materiales`}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
