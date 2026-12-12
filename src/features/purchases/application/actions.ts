'use server';

import { createHash } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/features/auth/application/session';
import type { MutationResult } from '@/features/workspace/application/actions';

export async function savePurchaseAction(payload: Record<string, unknown>): Promise<MutationResult & { id?: string }> {
  try {
    const { client } = await requireUser();
    const { data, error } = await client.rpc('nexo_save_material_intake', { p_payload: payload });

    if (error) {
      return { ok: false, message: error.message };
    }

    revalidatePath('/', 'layout');
    revalidatePath('/materiales/compras');
    revalidatePath('/pendientes');
    revalidatePath('/materiales');

    return {
      ok: true,
      message: payload.submit ? 'Compra enviada a verificación.' : 'Compra guardada en borrador.',
      id: data as string,
    };
  } catch (err: unknown) {
    return { ok: false, message: err instanceof Error ? err.message : 'Error inesperado al guardar la compra.' };
  }
}

export async function submitPurchaseAction(purchaseId: string): Promise<MutationResult> {
  try {
    const { client } = await requireUser();
    const { data, error } = await client.rpc('nexo_submit_purchase', { p_purchase_id: purchaseId });

    if (error) {
      return { ok: false, message: error.message };
    }

    revalidatePath('/', 'layout');
    revalidatePath('/materiales/compras');
    revalidatePath('/pendientes');

    const status = (data as { status?: string })?.status;
    const msg = status === 'blocked_budget'
      ? 'Compra enviada: Presupuesto insuficiente en el proyecto (bloqueada).'
      : 'Compra enviada a verificación exitosamente.';

    return { ok: true, message: msg };
  } catch (err: unknown) {
    return { ok: false, message: err instanceof Error ? err.message : 'Error al enviar la compra.' };
  }
}

export async function verifyPurchaseAction(
  purchaseId: string,
  decision: 'approve' | 'request_correction' | 'reject',
  reason?: string
): Promise<MutationResult> {
  try {
    const { client } = await requireUser();
    const { error } = await client.rpc('nexo_verify_purchase', {
      p_purchase_id: purchaseId,
      p_decision: decision,
      p_reason: reason ?? null,
    });

    if (error) {
      return { ok: false, message: error.message };
    }

    revalidatePath('/', 'layout');
    revalidatePath('/materiales/compras');
    revalidatePath('/pendientes');
    revalidatePath('/materiales');

    const msg = decision === 'approve'
      ? 'Compra aprobada e ingresada al inventario.'
      : decision === 'request_correction'
      ? 'Observación enviada al solicitante para corrección.'
      : 'Compra rechazada.';

    return { ok: true, message: msg };
  } catch (err: unknown) {
    return { ok: false, message: err instanceof Error ? err.message : 'Error al verificar la compra.' };
  }
}

export async function cancelPurchaseAction(purchaseId: string, reason: string): Promise<MutationResult> {
  try {
    const { client } = await requireUser();
    const { error } = await client.rpc('nexo_cancel_purchase', {
      p_purchase_id: purchaseId,
      p_reason: reason,
    });

    if (error) {
      return { ok: false, message: error.message };
    }

    revalidatePath('/', 'layout');
    revalidatePath('/materiales/compras');
    revalidatePath('/pendientes');
    revalidatePath('/materiales');

    return { ok: true, message: 'Compra anulada y stock revertido en kardex.' };
  } catch (err: unknown) {
    return { ok: false, message: err instanceof Error ? err.message : 'Error al anular la compra.' };
  }
}

async function uploadBucketFile(
  bucket: 'material-vouchers' | 'adjustment-evidence',
  formData: FormData,
  label: string
): Promise<{ ok: boolean; path?: string; sha256?: string; message?: string }> {
  try {
    const { client } = await requireUser();
    const file = formData.get('file') as File | null;
    const organizationId = formData.get('organization_id') as string | null;

    if (!file || !organizationId) {
      return { ok: false, message: 'Archivo u organización faltante.' };
    }

    if (file.size > 20971520) {
      return { ok: false, message: `${label} no debe superar los 20 MB.` };
    }

    const allowedMime = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
    if (!allowedMime.includes(file.type)) {
      return { ok: false, message: 'Formato inválido. Solo se admiten archivos PDF, JPG, PNG o WEBP.' };
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const hash = createHash('sha256').update(buffer).digest('hex');

    const ext = file.name.split('.').pop() || 'pdf';
    const storagePath = `${organizationId}/${hash}.${ext}`;

    const upload = await client.storage.from(bucket).upload(storagePath, buffer, {
      contentType: file.type,
      upsert: true,
    });

    if (upload.error) {
      return { ok: false, message: `Error al subir archivo: ${upload.error.message}` };
    }

    return {
      ok: true,
      path: storagePath,
      sha256: hash,
    };
  } catch (err: unknown) {
    return { ok: false, message: err instanceof Error ? err.message : 'Error al procesar el archivo.' };
  }
}

async function getBucketSignedUrl(
  bucket: 'material-vouchers' | 'adjustment-evidence',
  filePath: string,
  emptyMsg: string
): Promise<{ ok: boolean; url?: string; message?: string }> {
  try {
    const { client } = await requireUser();
    if (!filePath) {
      return { ok: false, message: emptyMsg };
    }

    const { data, error } = await client.storage.from(bucket).createSignedUrl(filePath, 3600);
    if (error || !data?.signedUrl) {
      return { ok: false, message: error?.message || 'No se pudo generar el enlace de descarga.' };
    }

    return { ok: true, url: data.signedUrl };
  } catch (err: unknown) {
    return { ok: false, message: err instanceof Error ? err.message : 'Error al obtener el archivo.' };
  }
}

export async function uploadVoucherAction(formData: FormData) {
  return uploadBucketFile('material-vouchers', formData, 'El comprobante');
}

export async function getVoucherUrlAction(filePath: string) {
  return getBucketSignedUrl('material-vouchers', filePath, 'Ruta de comprobante inválida.');
}

export async function uploadAdjustmentEvidenceAction(formData: FormData) {
  return uploadBucketFile('adjustment-evidence', formData, 'La evidencia');
}

export async function getAdjustmentEvidenceUrlAction(filePath: string) {
  return getBucketSignedUrl('adjustment-evidence', filePath, 'Ruta de evidencia inválida.');
}
