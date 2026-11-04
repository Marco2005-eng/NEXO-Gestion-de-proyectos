'use client';
import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { signOut } from '@/features/auth/application/actions';
import { Icon } from '@/components/shared/icon';
import { AppearanceSettings } from '@/features/appearance/appearance-settings';
import { useWorkspaceSelection } from '@/features/workspace/components/selection-provider';
import { canOpenModule } from '@/features/workspace/domain/module-access';
import type { Grant, Row } from '@/features/workspace/domain/types';

interface AppShellProps {
  children: React.ReactNode;
  connected: boolean;
  grants?: Grant[];
  platformAdmin?: boolean;
  organizations?: Row[];
  pendingCount?: number;
  alertCount?: number;
}

export function AppShell({
  children,
  connected,
  grants = [],
  platformAdmin = false,
  organizations = [],
  pendingCount = 0,
  alertCount = 0,
}: AppShellProps) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const params = useSearchParams();
  const { organizationId } = useWorkspaceSelection();

  const preview = path === '/vista-previa';
  const currentPath = preview ? '/' + (params.get('modulo') ?? '') : path;
  const currentQuery = params.toString();

  const currentOrg = organizations.find(o => o.id === organizationId);
  const materialsEnabled = currentOrg ? currentOrg.materials_enabled !== false : true;

  const userCanSeeMaterials =
    materialsEnabled &&
    (preview ||
      platformAdmin ||
      grants.some(
        g =>
          (!organizationId || g.organizationId === organizationId) &&
          g.codes.some(c => c.startsWith('material.'))
      ));

  const href = (targetPath: string) => {
    if (!preview) return targetPath;
    const clean = targetPath.replace(/^\//, '');
    const [slug, query] = clean.split('?');
    if (!slug) return '/vista-previa';
    return `/vista-previa?modulo=${slug}${query ? '&' + query : ''}`;
  };

  const isActive = (targetPath: string) => {
    if (targetPath === '/') return currentPath === '/';
    if (targetPath.includes('?')) {
      const [base, query] = targetPath.split('?');
      return currentPath === base && currentQuery.includes(query);
    }
    return currentPath.startsWith(targetPath);
  };

  return (
    <div className="shell">
      <button
        className="mobile-menu icon-button"
        aria-label="Abrir menú"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Icon name="menu" />
      </button>

      {open && <button className="sidebar-shade" aria-label="Cerrar menú" onClick={() => setOpen(false)} />}

      <aside className={'sidebar sidebar-organized ' + (open ? 'is-open' : '')}>
        <div className="sidebar-header">
          <Link href={href('/')} className="brand" onClick={() => setOpen(false)}>
            <span className="brand-mark">n</span>
            <span>
              Nexo<span className="brand-dot">.</span>
            </span>
          </Link>
          <div className="workspace-label">
            <Icon name="projects" size={15} />
            {currentOrg?.name ? String(currentOrg.name) : 'Espacio de trabajo'}
          </div>
        </div>

        <nav className="sidebar-navigation" aria-label="Navegación principal">
          {/* GRUPO 1: MI TRABAJO */}
          <div className="sidebar-nav-group">
            <span className="nav-caption">MI TRABAJO</span>

            <Link
              className={isActive('/') ? 'active' : ''}
              aria-current={isActive('/') ? 'page' : undefined}
              href={href('/')}
              onClick={() => setOpen(false)}
            >
              <Icon name="home" size={18} />
              <span>Inicio</span>
            </Link>

            <Link
              className={isActive('/pendientes') ? 'active' : ''}
              aria-current={isActive('/pendientes') ? 'page' : undefined}
              href={href('/pendientes')}
              onClick={() => setOpen(false)}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <Icon name="approvals" size={18} />
                <span>Mis pendientes</span>
              </span>
              {pendingCount > 0 && (
                <span
                  style={{
                    background: 'var(--accent)',
                    color: '#fff',
                    borderRadius: 10,
                    padding: '1px 7px',
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                >
                  {pendingCount}
                </span>
              )}
            </Link>

            <Link
              className={isActive('/tareas?vista=mias') ? 'active' : ''}
              aria-current={isActive('/tareas?vista=mias') ? 'page' : undefined}
              href={href('/tareas?vista=mias')}
              onClick={() => setOpen(false)}
            >
              <Icon name="tasks" size={18} />
              <span>Mis tareas</span>
            </Link>
          </div>

          {/* GRUPO 2: PROYECTOS */}
          <div className="sidebar-nav-group">
            <span className="nav-caption">PROYECTOS</span>

            <Link
              className={isActive('/proyectos') ? 'active' : ''}
              aria-current={isActive('/proyectos') ? 'page' : undefined}
              href={href('/proyectos')}
              onClick={() => setOpen(false)}
            >
              <Icon name="projects" size={18} />
              <span>Proyectos</span>
            </Link>

            <Link
              className={isActive('/cronograma') ? 'active' : ''}
              aria-current={isActive('/cronograma') ? 'page' : undefined}
              href={href('/cronograma')}
              onClick={() => setOpen(false)}
            >
              <Icon name="calendar" size={18} />
              <span>Cronograma</span>
            </Link>

            <Link
              className={isActive('/alertas') ? 'active' : ''}
              aria-current={isActive('/alertas') ? 'page' : undefined}
              href={href('/alertas')}
              onClick={() => setOpen(false)}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <Icon name="bell" size={18} />
                <span>Alertas</span>
              </span>
              {alertCount > 0 && (
                <span
                  style={{
                    background: '#e28a1c',
                    color: '#fff',
                    borderRadius: 10,
                    padding: '1px 7px',
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                >
                  {alertCount}
                </span>
              )}
            </Link>

            {(preview || platformAdmin || canOpenModule(grants, 'reportes', organizationId)) && (
              <Link
                className={isActive('/reportes') ? 'active' : ''}
                aria-current={isActive('/reportes') ? 'page' : undefined}
                href={href('/reportes')}
                onClick={() => setOpen(false)}
              >
                <Icon name="reports" size={18} />
                <span>Reportes</span>
              </Link>
            )}
          </div>

          {/* GRUPO 3: MATERIALES (Condicionado a materials_enabled y permisos) */}
          {userCanSeeMaterials && (
            <div className="sidebar-nav-group">
              <span className="nav-caption">MATERIALES</span>

              <Link
                className={currentPath === '/materiales' ? 'active' : ''}
                aria-current={currentPath === '/materiales' ? 'page' : undefined}
                href={href('/materiales')}
                onClick={() => setOpen(false)}
              >
                <Icon name="materials" size={18} />
                <span>Inventario y kardex</span>
              </Link>

              <Link
                className={isActive('/materiales/compras') ? 'active' : ''}
                aria-current={isActive('/materiales/compras') ? 'page' : undefined}
                href={href('/materiales/compras')}
                onClick={() => setOpen(false)}
              >
                <Icon name="download" size={18} />
                <span>Compras</span>
              </Link>

              <Link
                className={isActive('/solicitudes') ? 'active' : ''}
                aria-current={isActive('/solicitudes') ? 'page' : undefined}
                href={href('/solicitudes')}
                onClick={() => setOpen(false)}
              >
                <Icon name="requests" size={18} />
                <span>Solicitudes y salidas</span>
              </Link>

              <Link
                className={isActive('/materiales/devoluciones') ? 'active' : ''}
                aria-current={isActive('/materiales/devoluciones') ? 'page' : undefined}
                href={href('/materiales/devoluciones')}
                onClick={() => setOpen(false)}
              >
                <Icon name="arrow" size={18} />
                <span>Devoluciones</span>
              </Link>

              <Link
                className={isActive('/materiales/ajustes') ? 'active' : ''}
                aria-current={isActive('/materiales/ajustes') ? 'page' : undefined}
                href={href('/materiales/ajustes')}
                onClick={() => setOpen(false)}
              >
                <Icon name="grid" size={18} />
                <span>Ajustes y traslados</span>
              </Link>
            </div>
          )}

          {/* GRUPO 4: APOYO */}
          <div className="sidebar-nav-group">
            <span className="nav-caption">APOYO</span>

            {(preview || platformAdmin || canOpenModule(grants, 'documentos', organizationId)) && (
              <Link
                className={isActive('/documentos') ? 'active' : ''}
                aria-current={isActive('/documentos') ? 'page' : undefined}
                href={href('/documentos')}
                onClick={() => setOpen(false)}
              >
                <Icon name="documents" size={18} />
                <span>Documentos</span>
              </Link>
            )}

            {(preview || platformAdmin || canOpenModule(grants, 'diagramas', organizationId)) && (
              <Link
                className={isActive('/diagramas') ? 'active' : ''}
                aria-current={isActive('/diagramas') ? 'page' : undefined}
                href={href('/diagramas')}
                onClick={() => setOpen(false)}
              >
                <Icon name="diagrams" size={18} />
                <span>Diagramas</span>
              </Link>
            )}

            {(preview || platformAdmin || canOpenModule(grants, 'administracion', organizationId)) && (
              <Link
                className={isActive('/administracion') ? 'active' : ''}
                aria-current={isActive('/administracion') ? 'page' : undefined}
                href={href('/administracion')}
                onClick={() => setOpen(false)}
              >
                <Icon name="administration" size={18} />
                <span>Administración</span>
              </Link>
            )}

            {platformAdmin && (
              <Link
                href="/sistema"
                className={path === '/sistema' ? 'active' : ''}
                aria-current={path === '/sistema' ? 'page' : undefined}
                onClick={() => setOpen(false)}
              >
                <Icon name="administration" size={18} />
                <span>Administrar Nexo</span>
              </Link>
            )}
          </div>
        </nav>

        <div className="sidebar-bottom">
          <span className="nav-caption">Mi cuenta</span>

          {connected && (
            <Link
              className={'sidebar-account-link ' + (path === '/perfil' ? 'active' : '')}
              aria-current={path === '/perfil' ? 'page' : undefined}
              href="/perfil"
              onClick={() => setOpen(false)}
            >
              <Icon name="administration" size={18} />
              <span>Mi perfil</span>
            </Link>
          )}

          <AppearanceSettings />

          {connected && (
            <form action={signOut}>
              <button className="logout-button">
                <Icon name="logout" size={18} />
                <span>Cerrar sesión</span>
              </button>
            </form>
          )}

          <div className={'sidebar-connection ' + (connected ? 'connected' : 'preview')}>
            <span className="sidebar-connection-dot" />
            <div>
              <strong>{connected ? 'Conectado' : 'Vista de prueba'}</strong>
              <small>{connected ? 'Datos de tu organización' : 'Datos ilustrativos'}</small>
            </div>
          </div>

          <span className="sidebar-version">NEXO · GESTIÓN EMPRESARIAL</span>
        </div>
      </aside>

      <main className="main-content">{children}</main>
    </div>
  );
}
