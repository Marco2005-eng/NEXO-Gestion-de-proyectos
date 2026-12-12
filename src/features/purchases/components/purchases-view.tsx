'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Icon } from '@/components/shared/icon';
import { Dialog } from '@/features/workspace/components/dialog';
import { useWorkspaceSelection } from '@/features/workspace/components/selection-provider';
import { MaterialEntry } from '@/features/materials/components/material-entry';
import { hasGrant } from '@/features/workspace/domain/types';
import type { WorkspaceData } from '@/features/workspace/domain/types';
import type { MaterialPurchase, MaterialPurchaseItem } from '../domain/types';
import {
  savePurchaseAction,
  verifyPurchaseAction,
  cancelPurchaseAction,
  uploadVoucherAction,
  getVoucherUrlAction,
} from '../application/actions';

interface FormItem {
  material_id: string;
  quantity: number;
  unit_cost: number;
  new_material?: {sku:string;name:string;unit:string;kind:string};
}

const STATUS_LABELS: Record<string, { label: string; bg: string; color: string }> = {
  draft: { label: 'Borrador', bg: '#f1f5f9', color: '#475569' },
  pending_verification: { label: 'Por verificar', bg: '#fef3c7', color: '#b45309' },
  approved: { label: 'Aprobada', bg: '#dcfce7', color: '#15803d' },
  correction_requested: { label: 'Observada', bg: '#ffedd5', color: '#c2410c' },
  rejected: { label: 'Rechazada', bg: '#fee2e2', color: '#b91c1c' },
  blocked_budget: { label: 'Presupuesto insuficiente', bg: '#fee2e2', color: '#dc2626' },
  cancelled: { label: 'Anulada', bg: '#f3f4f6', color: '#9ca3af' },
};

export function PurchasesView({ data }: { data: WorkspaceData }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const targetPurchaseId = searchParams.get('id');
  const handledPurchaseIdRef = useRef<string | null>(null);
  const handledIntakeRef=useRef('');
  const { organizationId, projectId: selectedProject, setProjectId: setSelectedProject, ready:selectionReady } = useWorkspaceSelection();

  // Estados de vista y filtros
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  // Estados de modales
  const [initialStock, setInitialStock] = useState(false);
  const [clientToken, setClientToken] = useState('');
  const [showModal, setShowModal] = useState<boolean>(false);
  const [editingPurchase, setEditingPurchase] = useState<MaterialPurchase | null>(null);
  const [promptAction, setPromptAction] = useState<{
    purchaseId: string;
    type: 'request_correction' | 'reject' | 'cancel';
    title: string;
  } | null>(null);
  const [promptReason, setPromptReason] = useState<string>('');

  // Formulario de compra
  const [formWarehouse, setFormWarehouse] = useState<string>('');
  const [formProject, setFormProject] = useState<string>('');
  const [formVoucherType, setFormVoucherType] = useState<
    'factura' | 'boleta' | 'guia_remision' | 'recibo' | 'otro'
  >('factura');
  const [formSeries, setFormSeries] = useState<string>('');
  const [formNumber, setFormNumber] = useState<string>('');
  const [formIssueDate, setFormIssueDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [formSupplierName, setFormSupplierName] = useState<string>('');
  const [formSupplierRuc, setFormSupplierRuc] = useState<string>('');
  const [formItems, setFormItems] = useState<FormItem[]>([
    { material_id: '', quantity: 1, unit_cost: 0 },
  ]);
  const [voucherFile, setVoucherFile] = useState<File | null>(null);
  const [existingFilePath, setExistingFilePath] = useState<string | null>(null);
  const [existingFileHash, setExistingFileHash] = useState<string | null>(null);
  const [uploadingFile, setUploadingFile] = useState<boolean>(false);

  const rawPurchases = (data.materialPurchases ?? []) as unknown as MaterialPurchase[];
  const rawItems = (data.materialPurchaseItems ?? []) as unknown as MaterialPurchaseItem[];

  // Filtrar por organización
  const purchases = useMemo(() => {
    return rawPurchases.filter(p => (!organizationId || p.organization_id === organizationId) && (selectedProject === 'all' || p.project_id === selectedProject));
  }, [rawPurchases, organizationId, selectedProject]);

  // Almacenes de la organización
  const orgWarehouses = useMemo(() => {
    return data.warehouses.filter(
      w => (!organizationId || w.organization_id === organizationId) && w.is_active !== false && Boolean(w.project_id)
    );
  }, [data.warehouses, organizationId]);

  // Proyectos de la organización
  const orgProjects = useMemo(() => {
    return data.projects.filter(p => !organizationId || p.organization_id === organizationId);
  }, [data.projects, organizationId]);

  // Materiales de la organización
  const orgMaterials = useMemo(() => {
    return data.materials.filter(m => !organizationId || m.organization_id === organizationId);
  }, [data.materials, organizationId]);

  // Contadores
  const counts = useMemo(() => {
    return {
      all: purchases.length,
      pending: purchases.filter(p => p.status === 'pending_verification').length,
      approved: purchases.filter(p => p.status === 'approved').length,
      correction: purchases.filter(p => p.status === 'correction_requested').length,
      blocked: purchases.filter(p => p.status === 'blocked_budget').length,
    };
  }, [purchases]);

  // Compras filtradas
  const filteredPurchases = useMemo(() => {
    return purchases.filter(p => {
      if (selectedStatus !== 'all' && p.status !== selectedStatus) return false;
      if (selectedProject !== 'all' && p.project_id !== selectedProject) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const matchVoucher = `${p.voucher_series}-${p.voucher_number}`.toLowerCase().includes(q);
        const matchSupplier = p.supplier_name.toLowerCase().includes(q);
        const matchRuc = p.supplier_tax_id.toLowerCase().includes(q);
        if (!matchVoucher && !matchSupplier && !matchRuc) return false;
      }
      return true;
    });
  }, [purchases, selectedStatus, selectedProject, search]);

  // Cálculos del formulario
  const subtotal = useMemo(() => {
    return formItems.reduce(
      (acc, it) => acc + (Number(it.quantity) || 0) * (Number(it.unit_cost) || 0),
      0
    );
  }, [formItems]);

  const taxAmount = useMemo(() => {
    if (formVoucherType === 'factura') {
      return Math.round(subtotal * 0.18 * 100) / 100;
    }
    return 0;
  }, [subtotal, formVoucherType]);

  const total = useMemo(() => {
    return Math.round((subtotal + taxAmount) * 100) / 100;
  }, [subtotal, taxAmount]);

  // Abrir modal de nueva compra
  const handleOpenCreate = () => {
    setEditingPurchase(null);
    setClientToken(crypto.randomUUID());
    const project = selectedProject !== 'all' ? selectedProject : String(orgProjects[0]?.id ?? '');
    setFormProject(project);
    setFormWarehouse(String(orgWarehouses.find(w => w.project_id === project)?.id ?? ''));
    setFormVoucherType('factura');
    setFormSeries('');
    setFormNumber('');
    setFormIssueDate(new Date().toISOString().split('T')[0]);
    setFormSupplierName('');
    setFormSupplierRuc('');
    setFormItems([
      { material_id: '', quantity: 1, unit_cost: 0 },
    ]);
    setVoucherFile(null);
    setExistingFilePath(null);
    setExistingFileHash(null);
    setShowModal(true);
  };

  useEffect(()=>{
    if(!selectionReady||searchParams.get('registrar')!=='1')return;
    const key=searchParams.toString();if(handledIntakeRef.current===key)return;
    const project=String(searchParams.get('proyecto')??'');
    const material=String(searchParams.get('material')??'');
    const warehouse=String(searchParams.get('almacen')??'');
    if(!orgProjects.some(p=>p.id===project)||!orgMaterials.some(m=>m.id===material)||!orgWarehouses.some(w=>w.id===warehouse&&w.project_id===project)){
      handledIntakeRef.current=key;setFeedback({ok:false,msg:'El material o almacén de la alerta ya no está disponible en este proyecto.'});return;
    }
    if(selectedProject!==project){setSelectedProject(project);return;}
    handledIntakeRef.current=key;handleOpenCreate();
    setFormProject(project);setFormWarehouse(warehouse);
    const chosen=orgMaterials.find(m=>m.id===material);
    const stock=data.inventory.find(row=>row.material_id===material&&row.warehouse_id===warehouse);
    setFormItems([{material_id:material,quantity:0,unit_cost:Number(stock?.unit_cost??chosen?.standard_cost??0)}]);
  },[selectionReady,searchParams,selectedProject,orgProjects,orgMaterials,orgWarehouses]);

  // Abrir modal para subsanar
  const handleOpenEdit = (purchase: MaterialPurchase) => {
    setEditingPurchase(purchase);
    setFormWarehouse(purchase.warehouse_id);
    setFormProject(purchase.project_id || '');
    setFormVoucherType(purchase.voucher_type);
    setFormSeries(purchase.voucher_series);
    setFormNumber(purchase.voucher_number);
    setFormIssueDate(purchase.issue_date);
    setFormSupplierName(purchase.supplier_name);
    setFormSupplierRuc(purchase.supplier_tax_id);

    const items = rawItems.filter(it => it.purchase_id === purchase.id);
    if (items.length > 0) {
      setFormItems(
        items.map(it => ({
          material_id: it.material_id,
          quantity: it.quantity,
          unit_cost: it.unit_cost,
        }))
      );
    } else {
      setFormItems([
        { material_id: '', quantity: 1, unit_cost: 0 },
      ]);
    }

    setVoucherFile(null);
    setExistingFilePath(purchase.voucher_file_path);
    setExistingFileHash(purchase.voucher_file_sha256);
    setShowModal(true);
  };

  useEffect(() => {
    if (!selectionReady || !targetPurchaseId || handledPurchaseIdRef.current === targetPurchaseId) return;
    const match = rawPurchases.find(p => p.id === targetPurchaseId && p.organization_id===organizationId);
    if (!match) {handledPurchaseIdRef.current=targetPurchaseId;setFeedback({ok:false,msg:'La compra de la alerta ya no está disponible o no tienes acceso.'});return;}
    handledPurchaseIdRef.current = targetPurchaseId;
    setSelectedStatus('all');
    setSelectedProject(match.project_id||'all');
    setSearch(`${match.voucher_series}-${match.voucher_number}`);
    if (
      match.status === 'draft' ||
      match.status === 'correction_requested' ||
      match.status === 'blocked_budget'
    ) {
      handleOpenEdit(match);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [purchases, targetPurchaseId, selectionReady]);

  const updateNewMaterial=(index:number,field:'sku'|'name'|'unit'|'kind',value:string)=>setFormItems(items=>items.map((item,i)=>i===index&&item.new_material?{...item,new_material:{...item.new_material,[field]:value}}:item));

  // Guardar compra (borrador o envío)
  const handleSavePurchase = async (submit: boolean) => {
    if (!data.connected) {
      setFeedback({ok:false,msg:'Esta es una vista previa. Inicia sesión para registrar ingresos.'});
      return;
    }
    if (!organizationId) {
      setFeedback({ ok: false, msg: 'Selecciona una organización de trabajo.' });
      return;
    }
    if (!formProject || !orgWarehouses.some(w => w.id === formWarehouse && w.project_id === formProject)) {
      setFeedback({ ok: false, msg: 'Selecciona el proyecto y uno de sus almacenes de destino.' });
      return;
    }
    if (!formSeries.trim() || !formNumber.trim()) {
      setFeedback({ ok: false, msg: 'Indica la serie y número de comprobante.' });
      return;
    }
    if (!formSupplierName.trim()) {
      setFeedback({ ok: false, msg: 'Indica la razón social del proveedor.' });
      return;
    }
    if (!/^[0-9]{11}$/.test(formSupplierRuc.trim())) {
      setFeedback({ ok: false, msg: 'El RUC debe tener exactamente 11 dígitos numéricos.' });
      return;
    }
    if (formItems.some(it => (!it.material_id && !it.new_material) || (it.new_material && (!it.new_material.sku.trim() || !it.new_material.name.trim() || !it.new_material.unit.trim())) || !Number.isFinite(it.quantity) || !Number.isFinite(it.unit_cost) || it.quantity <= 0 || it.unit_cost <= 0)) {
      setFeedback({
        ok: false,
        msg: 'Todos los ítems deben tener material, cantidad (>0) y costo unitario (>0).',
      });
      return;
    }

    let filePath = existingFilePath;
    let fileHash = existingFileHash;

    if (voucherFile) {
      setUploadingFile(true);
      const fd = new FormData();
      fd.append('file', voucherFile);
      fd.append('organization_id', organizationId);
      const uploadRes = await uploadVoucherAction(fd);
      setUploadingFile(false);
      if (!uploadRes.ok) {
        setFeedback({ ok: false, msg: uploadRes.message || 'Error al subir comprobante.' });
        return;
      }
      filePath = uploadRes.path || null;
      fileHash = uploadRes.sha256 || null;
    }

    if (submit && (!filePath || !fileHash)) {
      setFeedback({
        ok: false,
        msg: 'Para enviar a verificación es obligatorio adjuntar el archivo del comprobante.',
      });
      return;
    }

    startTransition(async () => {
      const payload: Record<string, unknown> = {
        id: editingPurchase?.id || undefined,
        organization_id: organizationId,
        warehouse_id: formWarehouse,
        project_id: formProject || undefined,
        voucher_type: formVoucherType,
        voucher_series: formSeries.trim().toUpperCase(),
        voucher_number: formNumber.trim(),
        issue_date: formIssueDate,
        supplier_name: formSupplierName.trim(),
        supplier_tax_id: formSupplierRuc.trim(),
        currency: 'PEN',
        subtotal,
        tax_amount: taxAmount,
        total,
        voucher_file_path: filePath,
        voucher_file_sha256: fileHash,
        submit,
        client_token: editingPurchase ? undefined : clientToken,
        items: formItems.map(it => ({
          material_id: it.material_id || undefined,
          new_material: it.new_material,
          quantity: Number(it.quantity),
          unit_cost: Number(it.unit_cost),
        })),
      };

      const res = await savePurchaseAction(payload);
      if (res.ok) {
        setFeedback({ ok: true, msg: res.message });
        setShowModal(false);
        router.refresh();
      } else {
        setFeedback({ ok: false, msg: res.message });
      }
    });
  };

  // Ver comprobante adjunto
  const handleViewVoucher = async (filePath: string | null) => {
    if (!filePath) {
      alert('Esta compra no cuenta con archivo digital adjunto (compra histórica).');
      return;
    }
    const res = await getVoucherUrlAction(filePath);
    if (res.ok && res.url) {
      window.open(res.url, '_blank');
    } else {
      alert(res.message || 'No se pudo abrir el comprobante.');
    }
  };

  // Enviar prompt de corrección / rechazo / anulación
  const handleExecutePrompt = () => {
    if (!promptAction) return;
    if (promptReason.trim().length < 10) {
      alert('El motivo debe tener al menos 10 caracteres.');
      return;
    }

    startTransition(async () => {
      let res: { ok: boolean; message: string };
      if (promptAction.type === 'cancel') {
        res = await cancelPurchaseAction(promptAction.purchaseId, promptReason.trim());
      } else {
        res = await verifyPurchaseAction(
          promptAction.purchaseId,
          promptAction.type,
          promptReason.trim()
        );
      }

      setPromptAction(null);
      setPromptReason('');
      if (res.ok) {
        setFeedback({ ok: true, msg: res.message });
        router.refresh();
      } else {
        setFeedback({ ok: false, msg: res.message });
      }
    });
  };

  return (
    <div className="page-content">
      {/* Encabezado */}
      <header className="page-heading">
        <div>
          <span className="eyebrow">MATERIALES</span>
          <h1>Ingresos de materiales</h1>
          <p>
            Registra compras y reposiciones con su comprobante. El stock se suma cuando se aprueba la verificación.
          </p>
        </div>

        <div className="page-actions">
          {orgProjects.some(p => hasGrant(data.grants,'material.manage_stock',organizationId,String(p.id),p.area_id as string|null) && hasGrant(data.grants,'material.manage_catalog',organizationId,String(p.id),p.area_id as string|null)) && <button type="button" className="button secondary" onClick={()=>setInitialStock(true)}>Existencias previas / stock inicial</button>}
          <button type="button" className="button primary" onClick={handleOpenCreate}>
            <Icon name="plus" size={17} />
            <span>Registrar compra o reposición</span>
          </button>
        </div>
      </header>

      {feedback && (
        <div
          className={'notice ' + (feedback.ok ? 'team-success' : '')}
          role={feedback.ok ? 'status' : 'alert'}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}
        >
          <strong>{feedback.msg}</strong>
          <button
            type="button"
            className="icon-button"
            onClick={() => setFeedback(null)}
            aria-label="Cerrar aviso"
          >
            ✕
          </button>
        </div>
      )}

      {/* Tarjetas resumen */}
      <div className="kpi-filter-grid">
        {[
          { key: 'all', label: 'Todas las compras', count: counts.all, color: 'var(--accent)' },
          {
            key: 'pending_verification',
            label: 'Por verificar',
            count: counts.pending,
            color: '#b45309',
          },
          { key: 'approved', label: 'Aprobadas', count: counts.approved, color: '#15803d' },
          {
            key: 'correction_requested',
            label: 'Observadas',
            count: counts.correction,
            color: '#c2410c',
          },
          {
            key: 'blocked_budget',
            label: 'Presupuesto insuficiente',
            count: counts.blocked,
            color: '#dc2626',
          },
        ].map(card => {
          const active = selectedStatus === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setSelectedStatus(card.key)}
              className={'kpi-filter-card ' + (active ? 'is-active' : '')}
              style={
                active
                  ? { borderColor: card.color, boxShadow: `0 0 0 2px ${card.color}22` }
                  : undefined
              }
            >
              <span style={{ color: active ? card.color : undefined }}>{card.label}</span>
              <strong style={{ color: card.key !== 'all' ? card.color : undefined }}>
                {card.count}
              </strong>
            </button>
          );
        })}
      </div>

      {/* Barra de filtros */}
      <div className="toolbar">
        <label className="search-field">
          <Icon name="search" size={18} />
          <input
            type="search"
            placeholder="Buscar por proveedor, RUC o número de comprobante…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </label>

        {orgProjects.length > 0 && (
          <select
            aria-label="Filtrar por proyecto"
            value={selectedProject}
            onChange={e => setSelectedProject(e.target.value)}
          >
            <option value="all">Todos los proyectos</option>
            {orgProjects.map(p => (
              <option key={p.id as string} value={p.id as string}>
                {p.name as string}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Lista de compras */}
      {filteredPurchases.length === 0 ? (
        <div className="empty-state">
          <span className="empty-icon">
            <Icon name="download" size={30} />
          </span>
          <h3>No hay compras registradas</h3>
          <p>
            Las compras con comprobante aumentan el stock físico y alimentan el kardex una vez verificadas.
          </p>
          <div style={{ marginTop: 18 }}>
            <button type="button" className="button primary" onClick={handleOpenCreate}>
              <Icon name="plus" size={17} /> Registrar primera compra
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {filteredPurchases.map(purchase => {
            const statusConfig = STATUS_LABELS[purchase.status] || {
              label: purchase.status,
              bg: '#f1f5f9',
              color: '#334155',
            };
            const warehouse = orgWarehouses.find(w => w.id === purchase.warehouse_id);
            const project = orgProjects.find(p => p.id === purchase.project_id);
            const isCreator = purchase.created_by === data.userId;
            const items = rawItems.filter(it => it.purchase_id === purchase.id);

            return (
              <article
                key={purchase.id}
                className="panel"
                style={{
                  padding: '20px 24px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 14,
                }}
              >
                {/* Cabecera de compra */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    flexWrap: 'wrap',
                    gap: 14,
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          padding: '3px 9px',
                          borderRadius: 6,
                          background: statusConfig.bg,
                          color: statusConfig.color,
                          textTransform: 'uppercase',
                        }}
                      >
                        {statusConfig.label}
                      </span>

                      <span className="tag" style={{ textTransform: 'uppercase', fontWeight: 600 }}>
                        {purchase.voucher_type}
                      </span>

                      <strong style={{ fontSize: 16 }}>
                        {purchase.voucher_series}-{purchase.voucher_number}
                      </strong>

                      {purchase.legacy_without_voucher && (
                        <span className="muted" style={{ fontSize: 11, fontStyle: 'italic' }}>
                          (Histórica sin comprobante digital)
                        </span>
                      )}
                    </div>

                    <div style={{ fontSize: 14, fontWeight: 600, marginTop: 6 }}>
                      {purchase.supplier_name}{' '}
                      <span className="muted" style={{ fontWeight: 400 }}>
                        · RUC {purchase.supplier_tax_id}
                      </span>
                    </div>

                    <div
                      className="muted"
                      style={{
                        fontSize: 12,
                        marginTop: 6,
                        display: 'flex',
                        gap: 16,
                        flexWrap: 'wrap',
                      }}
                    >
                      <span>Emisión: {purchase.issue_date}</span>
                      <span>
                        Almacén: {warehouse?.name ? String(warehouse.name) : 'Almacén general'}
                      </span>
                      {project && <span>Proyecto: {String(project.name)}</span>}
                    </div>
                  </div>

                  <div style={{ textAlign: 'right' }}>
                    <span
                      className="muted"
                      style={{ fontSize: 10, textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.6px' }}
                    >
                      Total Facturado
                    </span>
                    <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--accent)', marginTop: 2 }}>
                      S/{' '}
                      {Number(purchase.total).toLocaleString('es-PE', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </div>
                    <small className="muted" style={{ fontSize: 11 }}>
                      Subtotal S/ {Number(purchase.subtotal).toFixed(2)} + IGV S/{' '}
                      {Number(purchase.tax_amount).toFixed(2)}
                    </small>
                  </div>
                </div>

                {/* Motivos de observación o anulación */}
                {purchase.rejection_reason && (
                  <div className="notice" style={{ marginBottom: 0 }}>
                    <strong>Observación del verificador:</strong> {purchase.rejection_reason}
                  </div>
                )}

                {purchase.cancellation_reason && (
                  <div
                    className="notice"
                    style={{
                      marginBottom: 0,
                      background: '#fef2f2',
                      borderColor: '#fecaca',
                      color: '#b91c1c',
                    }}
                  >
                    <strong>Motivo de anulación:</strong> {purchase.cancellation_reason}
                  </div>
                )}

                {/* Detalle de ítems */}
                {items.length > 0 && (
                  <div className="table-wrap" style={{ border: '1px solid var(--line)', borderRadius: 10 }}>
                    <table>
                      <thead>
                        <tr>
                          <th>Material</th>
                          <th style={{ textAlign: 'right' }}>Cantidad</th>
                          <th style={{ textAlign: 'right' }}>Costo Unit.</th>
                          <th style={{ textAlign: 'right' }}>Importe Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map(it => {
                          const mat = orgMaterials.find(m => m.id === it.material_id);
                          return (
                            <tr key={it.id}>
                              <td>
                                <strong style={{ color: 'var(--text)' }}>
                                  {mat?.name ? String(mat.name) : 'Material'}
                                </strong>
                                {mat?.sku && (
                                  <small className="table-subtitle">SKU: {String(mat.sku)}</small>
                                )}
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                {Number(it.quantity).toFixed(2)}{' '}
                                {mat?.unit_of_measure ? String(mat.unit_of_measure) : ''}
                              </td>
                              <td style={{ textAlign: 'right' }}>S/ {Number(it.unit_cost).toFixed(2)}</td>
                              <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--text)' }}>
                                S/ {Number(it.line_total).toFixed(2)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Barra de acciones según rol y estado */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 10,
                    borderTop: '1px solid var(--line)',
                    paddingTop: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {purchase.voucher_file_path ? (
                      <button
                        type="button"
                        className="button secondary small"
                        onClick={() => handleViewVoucher(purchase.voucher_file_path)}
                      >
                        <Icon name="documents" size={15} />
                        <span>Ver comprobante digital</span>
                      </button>
                    ) : (
                      <span className="muted" style={{ fontSize: 12 }}>
                        Sin archivo adjunto
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {purchase.status === 'draft' && isCreator && (
                      <button
                        type="button"
                        className="button secondary small"
                        onClick={() => handleOpenEdit(purchase)}
                      >
                        Adjuntar comprobante y enviar
                      </button>
                    )}

                    {purchase.status === 'correction_requested' && isCreator && (
                      <button
                        type="button"
                        className="button primary small"
                        onClick={() => handleOpenEdit(purchase)}
                      >
                        Subsanar observación y reenviar
                      </button>
                    )}

                    {(purchase.status === 'pending_verification' ||
                      purchase.status === 'blocked_budget') && (
                      <>
                        {isCreator ? (
                          <span className="tag">
                            Esperando verificación de otro usuario (SoD)
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="button secondary small"
                              disabled={isPending}
                              onClick={() => {
                                setPromptAction({
                                  purchaseId: purchase.id,
                                  type: 'request_correction',
                                  title: 'Observar compra y solicitar corrección',
                                });
                              }}
                            >
                              Observar
                            </button>

                            <button
                              type="button"
                              className="button danger small"
                              disabled={isPending}
                              onClick={() => {
                                setPromptAction({
                                  purchaseId: purchase.id,
                                  type: 'reject',
                                  title: 'Rechazar compra formalmente',
                                });
                              }}
                            >
                              Rechazar
                            </button>

                            <button
                              type="button"
                              className="button primary small"
                              disabled={isPending}
                              onClick={() => {
                                if (
                                  confirm(
                                    `¿Aprobar compra ${purchase.voucher_series}-${purchase.voucher_number}? Ingresará de inmediato al inventario físico.`
                                  )
                                ) {
                                  startTransition(async () => {
                                    const res = await verifyPurchaseAction(purchase.id, 'approve');
                                    if (res.ok) {
                                      setFeedback({ ok: true, msg: res.message });
                                      router.refresh();
                                    } else {
                                      setFeedback({ ok: false, msg: res.message });
                                    }
                                  });
                                }
                              }}
                            >
                              <Icon name="check" size={15} />
                              <span>Aprobar ingreso</span>
                            </button>
                          </>
                        )}
                      </>
                    )}

                    {purchase.status === 'approved' && (
                      <button
                        type="button"
                        className="button secondary small"
                        disabled={isPending}
                        onClick={() => {
                          setPromptAction({
                            purchaseId: purchase.id,
                            type: 'cancel',
                            title: 'Anular compra aprobada (reversión de inventario y costo)',
                          });
                        }}
                      >
                        Anular compra
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {initialStock && <MaterialEntry data={data} organizationId={organizationId} projectId={selectedProject} onClose={()=>setInitialStock(false)} onSaved={()=>{setInitialStock(false);router.refresh();}}/>}
      {/* Modal de Registro / Edición de Compra */}
      {showModal && (
        <Dialog
          title={
            editingPurchase
              ? `Subsanar Compra ${editingPurchase.voucher_series}-${editingPurchase.voucher_number}`
              : 'Registrar compra o reposición'
          }
          wide
          onClose={() => !isPending && !uploadingFile && setShowModal(false)}
        >
          <div className="editor-form">
            {feedback && !feedback.ok && <p className="notice" role="alert">{feedback.msg}</p>}
            <p className="notice">Compra o reposición: registra solo la cantidad que estás ingresando y adjunta el comprobante nuevo. Se conservará cada ingreso en el historial; el stock no cambia hasta aprobarlo.</p>
            <div className="form-grid">
              <div className="form-section-header full">
                <span className="request-step">01</span>
                <div>
                  <h3>Proveedor y datos del comprobante</h3>
                  <p>Registra la información tributaria tal como figura en el comprobante físico o electrónico.</p>
                </div>
              </div>

              <label>
                <span>
                  Proveedor (Razón Social) <span className="required">*</span>
                </span>
                <input
                  type="text"
                  placeholder="Ej.: Aceros Arequipa S.A.C."
                  value={formSupplierName}
                  onChange={e => setFormSupplierName(e.target.value)}
                />
              </label>

              <label>
                <span>
                  RUC del Proveedor (11 dígitos) <span className="required">*</span>
                </span>
                <input
                  type="text"
                  maxLength={11}
                  placeholder="20123456789"
                  value={formSupplierRuc}
                  onChange={e => setFormSupplierRuc(e.target.value.replace(/\D/g, ''))}
                />
              </label>

              <label>
                <span>
                  Tipo de comprobante <span className="required">*</span>
                </span>
                <select
                  value={formVoucherType}
                  onChange={e => setFormVoucherType(e.target.value as any)}
                >
                  <option value="factura">Factura Electrónica</option>
                  <option value="boleta">Boleta de Venta</option>
                  <option value="guia_remision">Guía de Remisión</option>
                  <option value="recibo">Recibo por Honorarios / Otro</option>
                  <option value="otro">Otro documento</option>
                </select>
              </label>

              <label>
                <span>
                  Fecha de emisión <span className="required">*</span>
                </span>
                <input
                  type="date"
                  max={new Date().toISOString().split('T')[0]}
                  value={formIssueDate}
                  onChange={e => setFormIssueDate(e.target.value)}
                />
              </label>

              <label>
                <span>
                  Serie <span className="required">*</span>
                </span>
                <input
                  type="text"
                  placeholder="F001"
                  value={formSeries}
                  onChange={e => setFormSeries(e.target.value.toUpperCase())}
                />
              </label>

              <label>
                <span>
                  Número correlativo <span className="required">*</span>
                </span>
                <input
                  type="text"
                  placeholder="00012345"
                  value={formNumber}
                  onChange={e => setFormNumber(e.target.value)}
                />
              </label>

              <div className="form-section-header full">
                <span className="request-step">02</span>
                <div>
                  <h3>Almacén de destino e imputación</h3>
                  <p>Define a qué almacén ingresará el stock y si el gasto afecta el presupuesto de un proyecto.</p>
                </div>
              </div>

              <label>
                <span>
                  Almacén de destino <span className="required">*</span>
                </span>
                <select value={formWarehouse} onChange={e => setFormWarehouse(e.target.value)}>
                  <option value="">Selecciona un almacén del proyecto</option>
                  {orgWarehouses.filter(w => w.project_id === formProject).map(w => (
                    <option key={w.id as string} value={w.id as string}>
                      {w.name as string}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>Proyecto de la compra <span className="required">*</span></span>
                <select value={formProject} onChange={e => {setFormProject(e.target.value);setFormWarehouse('');}}>
                  <option value="">Selecciona un proyecto</option>
                  {orgProjects.map(p => (
                    <option key={p.id as string} value={p.id as string}>
                      {p.name as string}
                    </option>
                  ))}
                </select>
              </label>

              <div className="form-section-header full">
                <span className="request-step">03</span>
                <div style={{ flex: 1 }}>
                  <h3>Materiales facturados</h3>
                  <p>Detalla las unidades y costos unitarios sin IGV.</p>
                </div>
                <button
                  type="button"
                  className="button secondary small"
                  onClick={() =>
                    setFormItems([
                      ...formItems,
                      {
                        material_id: '',
                        quantity: 1,
                        unit_cost: 0,
                      },
                    ])
                  }
                >
                  <Icon name="plus" size={14} /> Agregar ítem
                </button>
              </div>

              <div className="full" style={{ display: 'grid', gap: 10 }}>
                {formItems.map((item, idx) => (
                  <div key={idx} className="form-item-card">
                    <div className="form-item-grid-3">
                      <label>
                        <span>Material</span>
                        <select
                          value={item.new_material?'new':item.material_id}
                          onChange={e => {
                            const copy = [...formItems];
                            const id=e.target.value;
                            const chosen=orgMaterials.find(m=>m.id===id);
                            const stock=data.inventory.find(r=>r.material_id===id && r.warehouse_id===formWarehouse);
                            copy[idx]={...copy[idx],material_id:id==='new'?'':id,new_material:id==='new'?{sku:'',name:'',unit:'unidad',kind:'consumable'}:undefined,unit_cost:Number(stock?.unit_cost??chosen?.standard_cost??0)};
                            setFormItems(copy);
                          }}
                        >
                          <option value="" disabled>Selecciona un material</option>
                          {hasGrant(data.grants,'material.manage_catalog',organizationId,formProject,orgProjects.find(p=>p.id===formProject)?.area_id as string|null) && <option value="new">+ Crear material nuevo</option>}
                          {orgMaterials.map(m => (
                            <option key={m.id as string} value={m.id as string}>
                              {m.name as string} ({m.unit_of_measure as string})
                            </option>
                          ))}
                        </select>
                      </label>

                      <label>
                        <span>Cantidad</span>
                        <input
                          type="number"
                          min={0.01}
                          step="any"
                          placeholder="0.00"
                          value={item.quantity || ''}
                          onChange={e => {
                            const copy = [...formItems];
                            copy[idx].quantity = parseFloat(e.target.value) || 0;
                            setFormItems(copy);
                          }}
                        />
                      </label>

                      <label>
                        <span>Costo Unit. (S/)</span>
                        <input
                          type="number"
                          min={0.01}
                          step="any"
                          placeholder="0.00"
                          value={item.unit_cost || ''}
                          onChange={e => {
                            const copy = [...formItems];
                            copy[idx].unit_cost = parseFloat(e.target.value) || 0;
                            setFormItems(copy);
                          }}
                        />
                      </label>

                      {formItems.length > 1 && (
                        <button
                          type="button"
                          className="icon-button"
                          aria-label="Eliminar ítem"
                          onClick={() => setFormItems(formItems.filter((_, i) => i !== idx))}
                          style={{ color: '#c64b49', alignSelf: 'end', marginBottom: 4 }}
                        >
                          <Icon name="close" size={16} />
                        </button>
                      )}
                    </div>
                    {item.new_material ? <div className="purchase-new-material">
                      <p className="form-help full">Se creará la ficha al guardar. Las existencias ingresarán cuando se verifique la compra.</p>
                      <label>Código / SKU<input required maxLength={40} value={item.new_material.sku} onChange={e=>updateNewMaterial(idx,'sku',e.target.value)}/></label>
                      <label>Nombre del material<input required maxLength={200} value={item.new_material.name} onChange={e=>updateNewMaterial(idx,'name',e.target.value)}/></label>
                      <label>Unidad de medida<select value={['unidad','metro','caja','paquete','kilogramo'].includes(item.new_material.unit)?item.new_material.unit:'other'} onChange={e=>updateNewMaterial(idx,'unit',e.target.value==='other'?'':e.target.value)}>{['unidad','metro','caja','paquete','kilogramo'].map(unit=><option key={unit} value={unit}>{unit[0].toUpperCase()+unit.slice(1)}</option>)}<option value="other">Otra…</option></select></label>
                      {!['unidad','metro','caja','paquete','kilogramo'].includes(item.new_material.unit) && <label>Otra unidad<input required maxLength={40} value={item.new_material.unit} onChange={e=>updateNewMaterial(idx,'unit',e.target.value)} placeholder="Ej.: litro, rollo…"/></label>}
                      <label>Clasificación<select value={item.new_material.kind} onChange={e=>updateNewMaterial(idx,'kind',e.target.value)}><option value="consumable">Consumible</option><option value="returnable">Equipo o herramienta retornable</option></select></label>
                    </div> : item.material_id && <p className="form-help">Código: {String(orgMaterials.find(m=>m.id===item.material_id)?.sku??'')} · Clasificación: {orgMaterials.find(m=>m.id===item.material_id)?.material_kind==='returnable'?'Retornable':'Consumible'}. Precio sugerido editable: confirma el costo con tu comprobante. La cantidad corresponde solo a este ingreso.</p>}
                  </div>
                ))}

                <div className="request-total">
                  <div>
                    <span>Resumen del comprobante</span>
                    <small>
                      Subtotal: S/ {subtotal.toFixed(2)} · IGV (18%): S/ {taxAmount.toFixed(2)}
                    </small>
                  </div>
                  <strong>S/ {total.toFixed(2)}</strong>
                </div>
              </div>

              <div className="full">
                <label className="document-upload-box">
                  <span className="document-upload-icon">
                    <Icon name="documents" size={22} />
                  </span>
                  <strong>
                    Archivo digital del comprobante <span className="required">*</span>
                  </strong>
                  <span>Formatos aceptados: PDF, JPG, PNG o WEBP (máx. 20 MB)</span>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp"
                    onChange={e => {
                      if (e.target.files?.[0]) {
                        setVoucherFile(e.target.files[0]);
                      }
                    }}
                  />
                  {existingFilePath && !voucherFile && (
                    <small style={{ color: '#15803d', fontWeight: 600 }}>
                      ✓ Archivo actual conservado ({existingFilePath})
                    </small>
                  )}
                </label>
              </div>
            </div>

            <div className="dialog-footer">
              <button
                type="button"
                className="button secondary"
                disabled={isPending || uploadingFile}
                onClick={() => setShowModal(false)}
              >
                Cancelar
              </button>

              <button
                type="button"
                className="button secondary"
                disabled={isPending || uploadingFile}
                onClick={() => handleSavePurchase(false)}
              >
                Guardar borrador
              </button>

              <button
                type="button"
                className="button primary"
                disabled={isPending || uploadingFile}
                onClick={() => handleSavePurchase(true)}
              >
                <Icon name="check" size={17} />
                <span>
                  {uploadingFile
                    ? 'Subiendo archivo…'
                    : isPending
                    ? 'Procesando…'
                    : 'Enviar a verificación'}
                </span>
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {/* Modal para solicitar observación, rechazo o anulación */}
      {promptAction && (
        <Dialog title={promptAction.title} onClose={() => setPromptAction(null)}>
          <div className="editor-form">
            <div className="form-grid">
              <p className="form-help full" style={{ margin: 0 }}>
                Indica de forma clara y detallada el motivo de la acción (mínimo 10 caracteres). Quedará registrado en la auditoría inmutable.
              </p>

              <label className="full">
                <span>
                  Motivo detallado <span className="required">*</span>
                </span>
                <textarea
                  rows={4}
                  placeholder="Escribe el motivo aquí (mínimo 10 caracteres)…"
                  value={promptReason}
                  onChange={e => setPromptReason(e.target.value)}
                />
              </label>
            </div>

            <div className="dialog-footer">
              <button
                type="button"
                className="button secondary"
                onClick={() => setPromptAction(null)}
              >
                Cancelar
              </button>

              <button
                type="button"
                className={
                  'button ' +
                  (promptAction.type === 'cancel' || promptAction.type === 'reject'
                    ? 'danger'
                    : 'primary')
                }
                disabled={isPending || promptReason.trim().length < 10}
                onClick={handleExecutePrompt}
              >
                Confirmar decisión
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
