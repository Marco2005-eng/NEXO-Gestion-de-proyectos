'use client';

import { useState, useMemo, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Icon } from '@/components/shared/icon';
import { useWorkspaceSelection } from '@/features/workspace/components/selection-provider';
import type { WorkspaceData, Row } from '@/features/workspace/domain/types';
import type { MaterialPurchase, MaterialPurchaseItem } from '../domain/types';
import {
  savePurchaseAction,
  submitPurchaseAction,
  verifyPurchaseAction,
  cancelPurchaseAction,
  uploadVoucherAction,
  getVoucherUrlAction,
} from '../application/actions';

interface FormItem {
  material_id: string;
  quantity: number;
  unit_cost: number;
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
  const { organizationId } = useWorkspaceSelection();

  // Estados de vista y filtros
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [selectedProject, setSelectedProject] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  // Estados de modales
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
  const [formVoucherType, setFormVoucherType] = useState<'factura' | 'boleta' | 'guia_remision' | 'recibo' | 'otro'>('factura');
  const [formSeries, setFormSeries] = useState<string>('');
  const [formNumber, setFormNumber] = useState<string>('');
  const [formIssueDate, setFormIssueDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [formSupplierName, setFormSupplierName] = useState<string>('');
  const [formSupplierRuc, setFormSupplierRuc] = useState<string>('');
  const [formItems, setFormItems] = useState<FormItem[]>([{ material_id: '', quantity: 1, unit_cost: 0 }]);
  const [voucherFile, setVoucherFile] = useState<File | null>(null);
  const [existingFilePath, setExistingFilePath] = useState<string | null>(null);
  const [existingFileHash, setExistingFileHash] = useState<string | null>(null);
  const [uploadingFile, setUploadingFile] = useState<boolean>(false);

  const rawPurchases = (data.materialPurchases ?? []) as unknown as MaterialPurchase[];
  const rawItems = (data.materialPurchaseItems ?? []) as unknown as MaterialPurchaseItem[];

  // Filtrar por organización
  const purchases = useMemo(() => {
    return rawPurchases.filter(p => !organizationId || p.organization_id === organizationId);
  }, [rawPurchases, organizationId]);

  // Almacenes de la organización
  const orgWarehouses = useMemo(() => {
    return data.warehouses.filter(w => (!organizationId || w.organization_id === organizationId) && w.is_active !== false);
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
    return formItems.reduce((acc, it) => acc + (Number(it.quantity) || 0) * (Number(it.unit_cost) || 0), 0);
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
    setFormWarehouse(orgWarehouses[0]?.id as string || '');
    setFormProject('');
    setFormVoucherType('factura');
    setFormSeries('');
    setFormNumber('');
    setFormIssueDate(new Date().toISOString().split('T')[0]);
    setFormSupplierName('');
    setFormSupplierRuc('');
    setFormItems([{ material_id: orgMaterials[0]?.id as string || '', quantity: 1, unit_cost: 0 }]);
    setVoucherFile(null);
    setExistingFilePath(null);
    setExistingFileHash(null);
    setShowModal(true);
  };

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
      setFormItems(items.map(it => ({ material_id: it.material_id, quantity: it.quantity, unit_cost: it.unit_cost })));
    } else {
      setFormItems([{ material_id: orgMaterials[0]?.id as string || '', quantity: 1, unit_cost: 0 }]);
    }

    setVoucherFile(null);
    setExistingFilePath(purchase.voucher_file_path);
    setExistingFileHash(purchase.voucher_file_sha256);
    setShowModal(true);
  };

  // Guardar compra (borrador o envío)
  const handleSavePurchase = async (submit: boolean) => {
    if (!organizationId) {
      setFeedback({ ok: false, msg: 'Selecciona una organización de trabajo.' });
      return;
    }
    if (!formWarehouse) {
      setFeedback({ ok: false, msg: 'Selecciona un almacén de destino.' });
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
    if (formItems.some(it => !it.material_id || it.quantity <= 0 || it.unit_cost <= 0)) {
      setFeedback({ ok: false, msg: 'Todos los ítems deben tener material, cantidad (>0) y costo unitario (>0).' });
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
      setFeedback({ ok: false, msg: 'Para enviar a verificación es obligatorio adjuntar el archivo del comprobante.' });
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
        items: formItems.map(it => ({
          material_id: it.material_id,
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
        res = await verifyPurchaseAction(promptAction.purchaseId, promptAction.type, promptReason.trim());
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
    <div style={{ padding: 24, maxWidth: 1280, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Encabezado */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 10,
              background: 'var(--accent-subtle, #e0f2fe)',
              color: 'var(--accent, #0284c7)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="download" size={24} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em' }}>
              Compras con Comprobante
            </h1>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted, #64748b)' }}>
              Entrada formal a almacén con sustento digital, validación tributaria y verificación en dos pasos.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          style={{
            padding: '9px 18px',
            borderRadius: 8,
            border: 'none',
            background: 'var(--accent, #0284c7)',
            color: '#fff',
            fontWeight: 600,
            fontSize: 13,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <span>+ Registrar compra</span>
        </button>
      </div>

      {feedback && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 8,
            fontSize: 13,
            background: feedback.ok ? '#f0fdf4' : '#fef2f2',
            color: feedback.ok ? '#15803d' : '#b91c1c',
            border: `1px solid ${feedback.ok ? '#bbf7d0' : '#fecaca'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span>{feedback.msg}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'inherit' }}
          >
            ✕
          </button>
        </div>
      )}

      {/* Tarjetas resumen */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
        <button
          type="button"
          onClick={() => setSelectedStatus('all')}
          style={{
            padding: '14px 16px',
            borderRadius: 10,
            border: selectedStatus === 'all' ? '2px solid var(--accent)' : '1px solid var(--border)',
            background: 'var(--card-bg, #fff)',
            textAlign: 'left',
            cursor: 'pointer',
          }}
        >
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Todas las compras</div>
          <div style={{ fontSize: 24, fontWeight: 800 }}>{counts.all}</div>
        </button>

        <button
          type="button"
          onClick={() => setSelectedStatus('pending_verification')}
          style={{
            padding: '14px 16px',
            borderRadius: 10,
            border: selectedStatus === 'pending_verification' ? '2px solid #b45309' : '1px solid var(--border)',
            background: selectedStatus === 'pending_verification' ? '#fffbeb' : 'var(--card-bg, #fff)',
            textAlign: 'left',
            cursor: 'pointer',
          }}
        >
          <div style={{ fontSize: 12, color: '#b45309', fontWeight: 600 }}>Por verificar</div>
          <div style={{ fontSize: 24, fontWeight: 800, color: '#b45309' }}>{counts.pending}</div>
        </button>

        <button
          type="button"
          onClick={() => setSelectedStatus('approved')}
          style={{
            padding: '14px 16px',
            borderRadius: 10,
            border: selectedStatus === 'approved' ? '2px solid #15803d' : '1px solid var(--border)',
            background: selectedStatus === 'approved' ? '#f0fdf4' : 'var(--card-bg, #fff)',
            textAlign: 'left',
            cursor: 'pointer',
          }}
        >
          <div style={{ fontSize: 12, color: '#15803d', fontWeight: 600 }}>Aprobadas</div>
          <div style={{ fontSize: 24, fontWeight: 800, color: '#15803d' }}>{counts.approved}</div>
        </button>

        <button
          type="button"
          onClick={() => setSelectedStatus('correction_requested')}
          style={{
            padding: '14px 16px',
            borderRadius: 10,
            border: selectedStatus === 'correction_requested' ? '2px solid #c2410c' : '1px solid var(--border)',
            background: selectedStatus === 'correction_requested' ? '#fff7ed' : 'var(--card-bg, #fff)',
            textAlign: 'left',
            cursor: 'pointer',
          }}
        >
          <div style={{ fontSize: 12, color: '#c2410c', fontWeight: 600 }}>Observadas</div>
          <div style={{ fontSize: 24, fontWeight: 800, color: '#c2410c' }}>{counts.correction}</div>
        </button>

        <button
          type="button"
          onClick={() => setSelectedStatus('blocked_budget')}
          style={{
            padding: '14px 16px',
            borderRadius: 10,
            border: selectedStatus === 'blocked_budget' ? '2px solid #dc2626' : '1px solid var(--border)',
            background: selectedStatus === 'blocked_budget' ? '#fef2f2' : 'var(--card-bg, #fff)',
            textAlign: 'left',
            cursor: 'pointer',
          }}
        >
          <div style={{ fontSize: 12, color: '#dc2626', fontWeight: 600 }}>Presupuesto insuficiente</div>
          <div style={{ fontSize: 24, fontWeight: 800, color: '#dc2626' }}>{counts.blocked}</div>
        </button>
      </div>

      {/* Barra de filtros */}
      <div
        style={{
          display: 'flex',
          gap: 12,
          flexWrap: 'wrap',
          alignItems: 'center',
          padding: 12,
          borderRadius: 10,
          background: 'var(--card-bg, #fff)',
          border: '1px solid var(--border)',
        }}
      >
        <div style={{ flex: '1 1 240px', minWidth: 200 }}>
          <input
            type="text"
            placeholder="Buscar por proveedor, RUC o número de comprobante..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{
              width: '100%',
              padding: '8px 12px',
              borderRadius: 6,
              border: '1px solid var(--border)',
              fontSize: 13,
              background: 'transparent',
              color: 'inherit',
            }}
          />
        </div>

        {orgProjects.length > 0 && (
          <div style={{ minWidth: 200 }}>
            <select
              value={selectedProject}
              onChange={e => setSelectedProject(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 10px',
                borderRadius: 6,
                border: '1px solid var(--border)',
                fontSize: 13,
                background: 'var(--card-bg, #fff)',
                color: 'inherit',
              }}
            >
              <option value="all">Todos los proyectos</option>
              {orgProjects.map(p => (
                <option key={p.id as string} value={p.id as string}>
                  {p.name as string}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Lista de compras */}
      {filteredPurchases.length === 0 ? (
        <div
          style={{
            padding: 48,
            textAlign: 'center',
            borderRadius: 12,
            border: '1px dashed var(--border)',
            background: 'var(--card-bg, #fff)',
          }}
        >
          <div style={{ fontSize: 32, marginBottom: 8 }}>📦</div>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>No hay compras registradas</h3>
          <p style={{ margin: '6px 0 16px 0', fontSize: 13, color: 'var(--text-muted)' }}>
            Las compras con comprobante aumentan el stock físico y alimentan el kardex una vez verificadas.
          </p>
          <button
            type="button"
            onClick={handleOpenCreate}
            style={{
              padding: '8px 16px',
              borderRadius: 8,
              border: 'none',
              background: 'var(--accent)',
              color: '#fff',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            + Registrar primera compra
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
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
              <div
                key={purchase.id}
                style={{
                  padding: 18,
                  borderRadius: 10,
                  border: '1px solid var(--border)',
                  background: 'var(--card-bg, #fff)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                {/* Cabecera de compra */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: 6,
                          background: statusConfig.bg,
                          color: statusConfig.color,
                          textTransform: 'uppercase',
                        }}
                      >
                        {statusConfig.label}
                      </span>

                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          padding: '2px 8px',
                          borderRadius: 6,
                          background: 'var(--border)',
                          textTransform: 'uppercase',
                        }}
                      >
                        {purchase.voucher_type}
                      </span>

                      <span style={{ fontSize: 15, fontWeight: 700 }}>
                        {purchase.voucher_series}-{purchase.voucher_number}
                      </span>

                      {purchase.legacy_without_voucher && (
                        <span style={{ fontSize: 11, color: '#64748b', fontStyle: 'italic' }}>
                          (Histórica sin comprobante digital)
                        </span>
                      )}
                    </div>

                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-main)', marginTop: 4 }}>
                      {purchase.supplier_name} <span style={{ color: 'var(--text-muted)' }}>· RUC {purchase.supplier_tax_id}</span>
                    </div>

                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2, display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                      <span>📅 Emisión: {purchase.issue_date}</span>
                      <span>🏭 Almacén: {warehouse?.name ? String(warehouse.name) : 'Almacén general'}</span>
                      {project && <span>📁 Proyecto: {String(project.name)}</span>}
                    </div>
                  </div>

                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
                      Total Facturado
                    </div>
                    <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-main)' }}>
                      S/ {Number(purchase.total).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      Subtotal S/ {Number(purchase.subtotal).toFixed(2)} + IGV S/ {Number(purchase.tax_amount).toFixed(2)}
                    </div>
                  </div>
                </div>

                {/* Motivos de observación o anulación */}
                {purchase.rejection_reason && (
                  <div
                    style={{
                      padding: '8px 12px',
                      borderRadius: 6,
                      background: '#fff7ed',
                      border: '1px solid #fed7aa',
                      color: '#c2410c',
                      fontSize: 12,
                    }}
                  >
                    <strong>Observación del verificador:</strong> {purchase.rejection_reason}
                  </div>
                )}

                {purchase.cancellation_reason && (
                  <div
                    style={{
                      padding: '8px 12px',
                      borderRadius: 6,
                      background: '#fef2f2',
                      border: '1px solid #fecaca',
                      color: '#b91c1c',
                      fontSize: 12,
                    }}
                  >
                    <strong>Motivo de anulación:</strong> {purchase.cancellation_reason}
                  </div>
                )}

                {/* Detalle de ítems */}
                {items.length > 0 && (
                  <div style={{ overflowX: 'auto', borderTop: '1px solid var(--border)', paddingTop: 10 }}>
                    <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
                      <thead>
                        <tr style={{ color: 'var(--text-muted)', textAlign: 'left' }}>
                          <th style={{ paddingBottom: 6 }}>Material</th>
                          <th style={{ paddingBottom: 6, textAlign: 'right' }}>Cantidad</th>
                          <th style={{ paddingBottom: 6, textAlign: 'right' }}>Costo Unit.</th>
                          <th style={{ paddingBottom: 6, textAlign: 'right' }}>Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map(it => {
                          const mat = orgMaterials.find(m => m.id === it.material_id);
                          return (
                            <tr key={it.id} style={{ borderTop: '1px dashed var(--border)' }}>
                              <td style={{ padding: '6px 0' }}>
                                <span style={{ fontWeight: 600 }}>{mat?.name ? String(mat.name) : 'Material'}</span>
                                {mat?.sku && <span style={{ color: 'var(--text-muted)', marginLeft: 6 }}>({String(mat.sku)})</span>}
                              </td>
                              <td style={{ padding: '6px 0', textAlign: 'right' }}>
                                {Number(it.quantity).toFixed(2)} {mat?.unit_of_measure ? String(mat.unit_of_measure) : ''}
                              </td>
                              <td style={{ padding: '6px 0', textAlign: 'right' }}>
                                S/ {Number(it.unit_cost).toFixed(2)}
                              </td>
                              <td style={{ padding: '6px 0', textAlign: 'right', fontWeight: 600 }}>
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
                    borderTop: '1px solid var(--border)',
                    paddingTop: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {purchase.voucher_file_path ? (
                      <button
                        type="button"
                        onClick={() => handleViewVoucher(purchase.voucher_file_path)}
                        style={{
                          padding: '6px 12px',
                          borderRadius: 6,
                          border: '1px solid var(--border)',
                          background: 'transparent',
                          fontSize: 12,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <span>📄 Ver comprobante</span>
                      </button>
                    ) : (
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Sin archivo adjunto</span>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {/* Caso 1: En borrador -> Enviar a verificación */}
                    {purchase.status === 'draft' && isCreator && (
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(purchase)}
                        style={{
                          padding: '6px 12px',
                          borderRadius: 6,
                          border: '1px solid var(--accent)',
                          background: 'transparent',
                          color: 'var(--accent)',
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        Adjuntar comprobante y enviar
                      </button>
                    )}

                    {/* Caso 2: Observada -> Subsanar para el creador */}
                    {purchase.status === 'correction_requested' && isCreator && (
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(purchase)}
                        style={{
                          padding: '6px 14px',
                          borderRadius: 6,
                          border: 'none',
                          background: '#c2410c',
                          color: '#fff',
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        Subsanar observación y reenviar
                      </button>
                    )}

                    {/* Caso 3: Por verificar / Bloqueada por presupuesto -> Verificador (con SoD) */}
                    {(purchase.status === 'pending_verification' || purchase.status === 'blocked_budget') && (
                      <>
                        {isCreator ? (
                          <span
                            style={{
                              fontSize: 12,
                              color: 'var(--text-muted)',
                              fontStyle: 'italic',
                              padding: '4px 8px',
                              background: 'var(--border)',
                              borderRadius: 4,
                            }}
                          >
                            Esperando verificación de otro usuario (SoD)
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => {
                                setPromptAction({
                                  purchaseId: purchase.id,
                                  type: 'request_correction',
                                  title: 'Observar compra y solicitar corrección',
                                });
                              }}
                              style={{
                                padding: '6px 12px',
                                borderRadius: 6,
                                border: '1px solid #fed7aa',
                                background: '#fff7ed',
                                color: '#c2410c',
                                fontSize: 12,
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              Observar
                            </button>

                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => {
                                setPromptAction({
                                  purchaseId: purchase.id,
                                  type: 'reject',
                                  title: 'Rechazar compra formalmente',
                                });
                              }}
                              style={{
                                padding: '6px 12px',
                                borderRadius: 6,
                                border: '1px solid #fecaca',
                                background: '#fef2f2',
                                color: '#b91c1c',
                                fontSize: 12,
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              Rechazar
                            </button>

                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => {
                                if (confirm(`¿Aprobar compra ${purchase.voucher_series}-${purchase.voucher_number}? Ingresará de inmediato al inventario físico.`)) {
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
                              style={{
                                padding: '6px 14px',
                                borderRadius: 6,
                                border: 'none',
                                background: '#15803d',
                                color: '#fff',
                                fontSize: 12,
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              Aprobar ingreso
                            </button>
                          </>
                        )}
                      </>
                    )}

                    {/* Caso 4: Aprobada -> Anulación con contra-movimiento */}
                    {purchase.status === 'approved' && (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => {
                          setPromptAction({
                            purchaseId: purchase.id,
                            type: 'cancel',
                            title: 'Anular compra aprobada (reversión de inventario y costo)',
                          });
                        }}
                        style={{
                          padding: '6px 12px',
                          borderRadius: 6,
                          border: '1px solid var(--border)',
                          background: 'transparent',
                          color: '#64748b',
                          fontSize: 12,
                          cursor: 'pointer',
                        }}
                      >
                        Anular
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal de Registro / Edición de Compra */}
      {showModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: 16,
          }}
        >
          <div
            style={{
              background: 'var(--card-bg, #fff)',
              borderRadius: 12,
              padding: 24,
              maxWidth: 720,
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)',
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>
                {editingPurchase ? `Subsanar Compra ${editingPurchase.voucher_series}-${editingPurchase.voucher_number}` : 'Nueva Compra con Comprobante'}
              </h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                style={{ background: 'transparent', border: 'none', fontSize: 18, cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            {/* Datos del proveedor y comprobante */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Proveedor (Razón Social) *
                </label>
                <input
                  type="text"
                  placeholder="Ej. Aceros Arequipa SAC"
                  value={formSupplierName}
                  onChange={e => setFormSupplierName(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 13 }}
                />
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  RUC del Proveedor (11 dígitos) *
                </label>
                <input
                  type="text"
                  maxLength={11}
                  placeholder="20123456789"
                  value={formSupplierRuc}
                  onChange={e => setFormSupplierRuc(e.target.value.replace(/\D/g, ''))}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 13 }}
                />
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Tipo de Comprobante *
                </label>
                <select
                  value={formVoucherType}
                  onChange={e => setFormVoucherType(e.target.value as any)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 13 }}
                >
                  <option value="factura">Factura</option>
                  <option value="boleta">Boleta de Venta</option>
                  <option value="guia_remision">Guía de Remisión</option>
                  <option value="recibo">Recibo</option>
                  <option value="otro">Otro</option>
                </select>
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Serie *
                </label>
                <input
                  type="text"
                  placeholder="F001"
                  value={formSeries}
                  onChange={e => setFormSeries(e.target.value.toUpperCase())}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 13 }}
                />
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Número *
                </label>
                <input
                  type="text"
                  placeholder="00012345"
                  value={formNumber}
                  onChange={e => setFormNumber(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 13 }}
                />
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Fecha de Emisión *
                </label>
                <input
                  type="date"
                  max={new Date().toISOString().split('T')[0]}
                  value={formIssueDate}
                  onChange={e => setFormIssueDate(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 13 }}
                />
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Almacén Destino *
                </label>
                <select
                  value={formWarehouse}
                  onChange={e => setFormWarehouse(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 13 }}
                >
                  {orgWarehouses.map(w => (
                    <option key={w.id as string} value={w.id as string}>
                      {w.name as string}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Proyecto Afectado (opcional)
                </label>
                <select
                  value={formProject}
                  onChange={e => setFormProject(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 13 }}
                >
                  <option value="">Ninguno (Uso general / Stock)</option>
                  {orgProjects.map(p => (
                    <option key={p.id as string} value={p.id as string}>
                      {p.name as string}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Ítems de la compra */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 700 }}>Materiales Facturados</span>
                <button
                  type="button"
                  onClick={() => setFormItems([...formItems, { material_id: orgMaterials[0]?.id as string || '', quantity: 1, unit_cost: 0 }])}
                  style={{
                    padding: '4px 8px',
                    borderRadius: 6,
                    border: '1px solid var(--border)',
                    background: 'transparent',
                    fontSize: 12,
                    cursor: 'pointer',
                  }}
                >
                  + Agregar material
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {formItems.map((item, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '2fr 1fr 1fr auto',
                      gap: 8,
                      alignItems: 'center',
                    }}
                  >
                    <select
                      value={item.material_id}
                      onChange={e => {
                        const copy = [...formItems];
                        copy[idx].material_id = e.target.value;
                        setFormItems(copy);
                      }}
                      style={{ padding: '7px 8px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 12 }}
                    >
                      {orgMaterials.map(m => (
                        <option key={m.id as string} value={m.id as string}>
                          {m.name as string} ({m.unit_of_measure as string})
                        </option>
                      ))}
                    </select>

                    <input
                      type="number"
                      min={0.01}
                      step="any"
                      placeholder="Cantidad"
                      value={item.quantity || ''}
                      onChange={e => {
                        const copy = [...formItems];
                        copy[idx].quantity = parseFloat(e.target.value) || 0;
                        setFormItems(copy);
                      }}
                      style={{ padding: '7px 8px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 12 }}
                    />

                    <input
                      type="number"
                      min={0.01}
                      step="any"
                      placeholder="Costo Unit. S/"
                      value={item.unit_cost || ''}
                      onChange={e => {
                        const copy = [...formItems];
                        copy[idx].unit_cost = parseFloat(e.target.value) || 0;
                        setFormItems(copy);
                      }}
                      style={{ padding: '7px 8px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 12 }}
                    />

                    {formItems.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setFormItems(formItems.filter((_, i) => i !== idx))}
                        style={{ background: 'transparent', border: 'none', color: '#b91c1c', cursor: 'pointer', fontSize: 16 }}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Resumen numérico */}
              <div
                style={{
                  marginTop: 12,
                  padding: 12,
                  borderRadius: 8,
                  background: 'var(--border)',
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: 20,
                  fontSize: 13,
                }}
              >
                <div>Subtotal: <strong>S/ {subtotal.toFixed(2)}</strong></div>
                <div>IGV (18%): <strong>S/ {taxAmount.toFixed(2)}</strong></div>
                <div>Total Factura: <strong style={{ color: 'var(--accent)', fontSize: 15 }}>S/ {total.toFixed(2)}</strong></div>
              </div>
            </div>

            {/* Archivo adjunto del comprobante */}
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
              <label style={{ fontSize: 12, fontWeight: 700, display: 'block', marginBottom: 4 }}>
                Archivo Digital del Comprobante (PDF, JPG, PNG · máx. 20 MB) *
              </label>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                onChange={e => {
                  if (e.target.files?.[0]) {
                    setVoucherFile(e.target.files[0]);
                  }
                }}
                style={{ fontSize: 12 }}
              />
              {existingFilePath && !voucherFile && (
                <div style={{ fontSize: 12, color: '#15803d', marginTop: 4 }}>
                  ✓ Archivo actual conservado ({existingFilePath})
                </div>
              )}
            </div>

            {/* Botones de acción del modal */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 12 }}>
              <button
                type="button"
                disabled={isPending || uploadingFile}
                onClick={() => setShowModal(false)}
                style={{
                  padding: '8px 14px',
                  borderRadius: 6,
                  border: '1px solid var(--border)',
                  background: 'transparent',
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                Cancelar
              </button>

              <button
                type="button"
                disabled={isPending || uploadingFile}
                onClick={() => handleSavePurchase(false)}
                style={{
                  padding: '8px 14px',
                  borderRadius: 6,
                  border: '1px solid var(--border)',
                  background: 'var(--card-bg, #fff)',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Guardar Borrador
              </button>

              <button
                type="button"
                disabled={isPending || uploadingFile}
                onClick={() => handleSavePurchase(true)}
                style={{
                  padding: '8px 16px',
                  borderRadius: 6,
                  border: 'none',
                  background: 'var(--accent, #0284c7)',
                  color: '#fff',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {uploadingFile ? 'Subiendo archivo...' : isPending ? 'Procesando...' : 'Enviar a Verificación'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal para solicitar observación, rechazo o anulación */}
      {promptAction && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1100,
            padding: 16,
          }}
        >
          <div
            style={{
              background: 'var(--card-bg, #fff)',
              borderRadius: 12,
              padding: 24,
              maxWidth: 500,
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
              {promptAction.title}
            </h3>

            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
              Indica de forma clara y detallada el motivo de la acción (mínimo 10 caracteres). Quedará registrado en la auditoría inmutable.
            </p>

            <textarea
              rows={4}
              placeholder="Escribe el motivo aquí..."
              value={promptReason}
              onChange={e => setPromptReason(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px',
                borderRadius: 6,
                border: '1px solid var(--border)',
                fontSize: 13,
                background: 'transparent',
                color: 'inherit',
              }}
            />

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                onClick={() => setPromptAction(null)}
                style={{
                  padding: '7px 12px',
                  borderRadius: 6,
                  border: '1px solid var(--border)',
                  background: 'transparent',
                  fontSize: 12,
                  cursor: 'pointer',
                }}
              >
                Cancelar
              </button>

              <button
                type="button"
                disabled={isPending || promptReason.trim().length < 10}
                onClick={handleExecutePrompt}
                style={{
                  padding: '7px 14px',
                  borderRadius: 6,
                  border: 'none',
                  background: promptAction.type === 'cancel' || promptAction.type === 'reject' ? '#dc2626' : '#c2410c',
                  color: '#fff',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: isPending || promptReason.trim().length < 10 ? 'not-allowed' : 'pointer',
                }}
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
