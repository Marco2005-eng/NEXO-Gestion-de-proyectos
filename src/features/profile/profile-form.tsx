'use client';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/shared/icon';
import { updatePersonalProfile } from './actions';

export function ProfileForm({
  profile,
  email,
  identity,
  ready,
}: {
  profile: Record<string, unknown>;
  email: string;
  identity: Record<string, unknown>;
  ready: boolean;
}) {
  const [busy, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const displayName = String(profile.display_name || email.split('@')[0] || 'Usuario');
  const initials = displayName.trim().slice(0, 2).toUpperCase();

  return (
    <div className="page-content">
      <div className="page-heading">
        <div>
          <span className="eyebrow">MI CUENTA</span>
          <h1>Mi perfil</h1>
          <p>Administra tu información personal y documento de identidad dentro de Nexo.</p>
        </div>
        <Link className="button secondary" href="/">
          <Icon name="arrow" size={16} /> Volver al inicio
        </Link>
      </div>

      <div className="profile-layout">
        <aside className="panel profile-summary-card">
          <span className="avatar profile-large-avatar">{initials}</span>
          <h2>{displayName}</h2>
          <p className="muted">{email}</p>
          <div className="profile-summary-badges">
            <span className="status status-completed">
              <span /> Cuenta verificada
            </span>
          </div>
          <div className="profile-summary-note">
            <Icon name="approvals" size={16} />
            <small>
              Tus roles, permisos y proyectos asignados son gestionados por el administrador de tu organización.
            </small>
          </div>
        </aside>

        <form
          className="panel profile-editor-card"
          onSubmit={e => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            start(async () => {
              try {
                setResult(await updatePersonalProfile(form));
              } catch {
                setResult({ ok: false, message: 'No se pudo guardar. Revisa tu conexión.' });
              }
            });
          }}
        >
          <div className="form-grid">
            <div className="form-section-header full">
              <span className="request-step">01</span>
              <div>
                <h3>Datos personales y de contacto</h3>
                <p>Cómo te identifican tus compañeros en proyectos, tareas, vales y reportes.</p>
              </div>
            </div>

            <label className="full">
              <span>
                Nombre visible <span className="required">*</span>
              </span>
              <input
                name="display_name"
                required
                maxLength={150}
                placeholder="Ej.: Ing. Carlos Mendoza"
                defaultValue={String(profile.display_name ?? '')}
              />
            </label>

            <label>
              <span>Nombres</span>
              <input
                name="first_name"
                maxLength={100}
                autoComplete="given-name"
                placeholder="Tus nombres"
                defaultValue={String(profile.first_name ?? '')}
              />
            </label>

            <label>
              <span>Apellidos</span>
              <input
                name="last_name"
                maxLength={100}
                autoComplete="family-name"
                placeholder="Tus apellidos"
                defaultValue={String(profile.last_name ?? '')}
              />
            </label>

            <label>
              <span>Teléfono móvil</span>
              <input
                name="phone"
                type="tel"
                maxLength={30}
                autoComplete="tel"
                placeholder="Ej.: +51 999 999 999"
                defaultValue={String(profile.phone ?? '')}
              />
            </label>

            <label>
              <span>Correo de acceso</span>
              <input type="email" value={email} readOnly />
            </label>

            <div className="form-section-header full">
              <span className="request-step">02</span>
              <div>
                <h3>Documento de identidad (opcional)</h3>
                <p>Requerido para firmas de actas de inspección, vales de salida (VS) y devolución (VD).</p>
              </div>
            </div>

            <label>
              <span>Tipo de documento</span>
              <select name="identity_type" defaultValue={String(identity.identity_type ?? '')}>
                <option value="">Sin especificar</option>
                <option value="dni">DNI (Documento Nacional de Identidad)</option>
                <option value="ce">Carné de extranjería</option>
                <option value="passport">Pasaporte</option>
              </select>
            </label>

            <label>
              <span>Número de documento</span>
              <input
                name="identity_number"
                maxLength={30}
                autoComplete="off"
                placeholder="Número de documento"
                defaultValue={String(identity.identity_number ?? '')}
              />
            </label>

            {!ready && (
              <p className="notice full" role="alert">
                Ejecuta el SQL <code>09_perfil_personal.sql</code> para habilitar el guardado.
              </p>
            )}

            {result && (
              <div
                className={'notice full ' + (result.ok ? 'team-success' : '')}
                role={result.ok ? 'status' : 'alert'}
              >
                <strong>{result.message}</strong>
              </div>
            )}
          </div>

          <div className="dialog-footer">
            <button className="button primary" disabled={busy || !ready}>
              {busy ? 'Guardando…' : 'Guardar cambios'}
              <Icon name="check" size={17} />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
