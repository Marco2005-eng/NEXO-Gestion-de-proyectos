export interface MaterialPurchase {
  id: string;
  organization_id: string;
  warehouse_id: string;
  project_id: string | null;
  status: 'draft' | 'pending_verification' | 'approved' | 'correction_requested' | 'rejected' | 'blocked_budget' | 'cancelled';
  voucher_type: 'factura' | 'boleta' | 'guia_remision' | 'recibo' | 'otro';
  voucher_series: string;
  voucher_number: string;
  issue_date: string;
  supplier_name: string;
  supplier_tax_id: string;
  currency: string;
  subtotal: number;
  tax_amount: number;
  total: number;
  voucher_file_path: string | null;
  voucher_file_sha256: string | null;
  created_by: string;
  created_at: string;
  submitted_at: string | null;
  verified_by: string | null;
  verified_at: string | null;
  rejection_reason: string | null;
  cancellation_reason: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  legacy_without_voucher: boolean;
  updated_at: string;
}

export interface MaterialPurchaseItem {
  id: string;
  purchase_id: string;
  material_id: string;
  quantity: number;
  unit_cost: number;
  line_total: number;
  created_at: string;
}
