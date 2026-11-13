'use client';

import React from 'react';
import type { WorkspaceData } from '@/features/workspace/domain/types';
import { Dialog } from '@/features/workspace/components/dialog';
import { Icon } from '@/components/shared/icon';

/** Resuelve el nombre visible de un miembro a partir de `data.members` y `data.profiles`. */
export function resolveMemberDisplayName(
  data: Pick<WorkspaceData, 'members' | 'profiles'>,
  memberId: unknown,
  fallback: string
): string {
  const member = data.members.find((m) => m.id === memberId);
  const profile = member ? data.profiles.find((p) => p.id === member.user_id) : undefined;
  return String(profile?.display_name || fallback);
}

interface VoucherModalShellProps {
  dialogTitle: string;
  printableId: string;
  accentColor?: string;
  signatureColumns?: 2 | 4;
  printLabel: string;
  printIcon?: string;
  onClose: () => void;
  children: React.ReactNode;
}

export function VoucherModalShell({
  dialogTitle,
  printableId,
  accentColor = '#2563eb',
  signatureColumns = 2,
  printLabel,
  printIcon = 'attachment',
  onClose,
  children,
}: VoucherModalShellProps) {
  return (
    <Dialog title={dialogTitle} wide onClose={onClose}>
      <div className="voucher-container" id={printableId}>
        <style
          dangerouslySetInnerHTML={{
            __html: `
              @media print {
                body * { visibility: hidden; }
                #${printableId}, #${printableId} * { visibility: visible; }
                #${printableId} { position: fixed; left: 0; top: 0; width: 100%; padding: 24px; background: #fff; color: #000; font-family: sans-serif; }
                .voucher-actions { display: none !important; }
              }
              .voucher-container { padding: 8px 12px; display: flex; flex-direction: column; gap: 16px; font-size: 14px; }
              .voucher-header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid var(--border-color, #e2e8f0); padding-bottom: 12px; }
              .voucher-title { font-size: 20px; font-weight: 700; margin: 0 0 4px; }
              .voucher-code { font-size: 16px; font-weight: 600; color: ${accentColor}; }
              .voucher-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; background: var(--bg-muted, #f8fafc); padding: 12px; border-radius: 6px; }
              .voucher-meta-item label { display: block; font-size: 11px; text-transform: uppercase; color: var(--text-muted, #64748b); font-weight: 600; margin-bottom: 2px; }
              .voucher-meta-item strong, .voucher-meta-item span { font-size: 13px; color: var(--text-color, #0f172a); font-weight: 500; }
              .voucher-meta-item strong { font-weight: 700; }
              .voucher-table-wrap { overflow-x: auto; margin-top: 8px; }
              .voucher-table { width: 100%; border-collapse: collapse; text-align: left; font-size: 13px; }
              .voucher-table th, .voucher-table td { padding: 8px 10px; border-bottom: 1px solid var(--border-color, #e2e8f0); }
              .voucher-table th { background: var(--bg-muted, #f1f5f9); font-size: 12px; font-weight: 600; text-transform: uppercase; }
              .voucher-signatures { display: grid; grid-template-columns: repeat(${signatureColumns}, 1fr); gap: ${signatureColumns === 4 ? '16px' : '32px'}; margin-top: 36px; padding-top: 16px; text-align: center; }
              .voucher-sign-box { border-top: 1px solid #64748b; padding-top: 8px; text-align: center; }
              .voucher-sign-box strong { display: block; font-size: 13px; }
              .voucher-sign-box small { color: var(--text-muted, #64748b); font-size: 11px; }
              .voucher-sig-box { border-top: 1px dashed var(--border-color, #94a3b8); padding-top: 8px; font-size: 12px; }
              .voucher-sig-box .name { font-weight: 600; margin-bottom: 2px; }
              .voucher-sig-box .role { color: var(--text-muted, #64748b); font-size: 11px; }
              .voucher-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 16px; border-top: 1px solid var(--border-color, #e2e8f0); padding-top: 12px; }
              .badge-return { display: inline-block; padding: 2px 8px; border-radius: 9999px; font-size: 11px; font-weight: 600; }
              .badge-verified { background: #dcfce7; color: #15803d; }
              .badge-registered { background: #fef3c7; color: #b45309; }
              .badge-rejected { background: #fee2e2; color: #b91c1c; }
            `,
          }}
        />

        {children}

        <div className="voucher-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            Cerrar
          </button>
          <button type="button" className="button primary" onClick={() => window.print()}>
            <Icon name={printIcon} size={16} /> {printLabel}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
