'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { signOut } from '@/features/auth/application/actions';
import { Icon } from '@/components/shared/icon';
import { AppearanceSettings } from '@/features/appearance/appearance-settings';
import { NotificationsCenter } from '@/features/workspace/components/notifications-center';
import { HelpCenterTrigger } from '@/features/help/components/help-center-modal';
import { useWorkspaceSelection } from '@/features/workspace/components/selection-provider';
import { canOpenModule } from '@/features/workspace/domain/module-access';
import type { Grant, Row } from '@/features/workspace/domain/types';

interface AppShellProps {
  children: React.ReactNode;
  connected: boolean;
  userName?: string;
  userEmail?: string;
  notifications?: Row[];
  grants?: Grant[];
  platformAdmin?: boolean;
  organizations?: Row[];
  pendingCount?: number;
  alertCount?: number;
}

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Inicio',
  '/resumen': 'Inicio',
  '/pendientes': 'Mis pendientes',
  '/tareas': 'Tareas',
  '/proyectos': 'Proyectos',
  '/cronograma': 'Cronograma',
  '/alertas': 'Alertas',
  '/reportes': 'Reportes',
  '/materiales': 'Inventario y kardex',
  '/materiales/compras': 'Ingresos',
  '/solicitudes': 'Solicitudes y salidas',
  '/aprobaciones': 'Aprobaciones',
  '/materiales/devoluciones': 'Devoluciones',
  '/materiales/ajustes': 'Ajustes y traslados',
  '/documentos': 'Documentos',
  '/diagramas': 'Diagramas',
  '/administracion': 'Administración',
  '/perfil': 'Mi perfil',
  '/sistema': 'Administrar Nexo',
};

function computeInitials(name: string, email?: string): string {
  const clean = (name || '').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  if (clean.length >= 2) {
    return clean.slice(0, 2).toUpperCase();
  }
  if (email && email.length >= 2) {
    return email.slice(0, 2).toUpperCase();
  }
  return 'US';
}

export function AppShell({
  children,
  connected,
  userName = 'Usuario',
  userEmail = '',
  notifications = [],
  grants = [],
  platformAdmin = false,
  organizations = [],
  pendingCount = 0,
  alertCount = 0,
}: AppShellProps) {
  const [counts, setCounts] = useState({ pendingCount, alertCount });
  const updateCounts = useCallback((next: { pendingCount: number; alertCount: number }) => setCounts(next), []);
  const [open, setOpen] = useState(false);
  const sidebarRef = useRef<HTMLElement | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement | null>(null);
  const path = usePathname();
  const params = useSearchParams();
  const { organizationId, setOrganizationId, projectId, setProjectId, projects, ready } = useWorkspaceSelection();

  const preview = path === '/vista-previa';
  const currentPath = preview ? '/' + (params.get('modulo') ?? '') : path;
  const currentQuery = params.toString();

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 901px)');
    const closeOnDesktop = () => { if (desktop.matches) setOpen(false); };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, []);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const sidebar = sidebarRef.current;
    sidebar?.querySelector<HTMLButtonElement>('.sidebar-close')?.focus();
    function handleMenuKey(event: KeyboardEvent) {
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false); }
      if (event.key !== 'Tab' || !sidebar) return;
      const controls = Array.from(sidebar.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),select,input')).filter(element => element.getClientRects().length > 0);
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    document.addEventListener('keydown', handleMenuKey);
    return () => { document.removeEventListener('keydown', handleMenuKey); previous?.focus(); };
  }, [open]);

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

  useEffect(() => {
    setProfileOpen(false);
  }, [path, currentQuery]);

  useEffect(() => {
    if (!profileOpen) return;
    function handleOutside(e: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setProfileOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [profileOpen]);

  const href = (targetPath: string) => {
    if (!preview) return targetPath;
    const clean = targetPath.replace(/^\//, '');
    const [slug, query] = clean.split('?');
    if (!slug) return '/vista-previa';
    return `/vista-previa?modulo=${slug}${query ? '&' + query : ''}`;
  };

  const isActive = (targetPath: string) => {
    if (targetPath === '/') return currentPath === '/' || currentPath === '/resumen';
    if (targetPath.includes('?')) {
      const [base, query] = targetPath.split('?');
      return currentPath === base && currentQuery.includes(query);
    }
    return currentPath.startsWith(targetPath);
  };

  const currentSectionTitle = ROUTE_TITLES[currentPath] ?? 'Espacio de trabajo';

  const initials = computeInitials(userName, userEmail);
  const subtitleText = userEmail || (currentOrg?.name ? String(currentOrg.name) : 'Mi cuenta');

  return (
    <div className="shell">
      <button
        type="button"
        className="mobile-menu icon-button"
        aria-label="Abrir menú"
        aria-controls="workspace-navigation"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Icon name="menu" />
      </button>

      {open && (
        <button
          className="sidebar-shade"
          aria-label="Cerrar menú"
          onClick={() => setOpen(false)}
        />
      )}

      <aside id="workspace-navigation" ref={sidebarRef} className={'sidebar sidebar-organized ' + (open ? 'is-open' : '')}>
        <div className="sidebar-header">
          <button type="button" className="sidebar-close icon-button" aria-label="Cerrar navegación" onClick={() => setOpen(false)}><Icon name="close" /></button>
          <Link href={href('/')} className="brand" onClick={() => setOpen(false)}>
            <span className="brand-mark">n</span>
            <span>
              Nexo<span className="brand-dot">.</span>
            </span>
          </Link>
          <div
            className="workspace-label"
            title={currentOrg?.name ? String(currentOrg.name) : 'Espacio de trabajo'}
          >
            <Icon name="projects" size={15} />
            <span>{currentOrg?.name ? String(currentOrg.name) : 'Espacio de trabajo'}</span>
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
              <Icon name="home" size={17} />
              <span>Inicio</span>
            </Link>

            <Link
              className={'nav-item-with-badge ' + (isActive('/pendientes') ? 'active' : '')}
              aria-current={isActive('/pendientes') ? 'page' : undefined}
              href={href('/pendientes')}
              onClick={() => setOpen(false)}
            >
              <span className="nav-item-label">
                <Icon name="approvals" size={17} />
                <span>Mis pendientes</span>
              </span>
              {counts.pendingCount > 0 && (
                <span className="nav-badge nav-badge-accent">{counts.pendingCount}</span>
              )}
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
              <Icon name="projects" size={17} />
              <span>Proyectos</span>
            </Link>

            <Link
              className={isActive('/tareas') ? 'active' : ''}
              aria-current={isActive('/tareas') ? 'page' : undefined}
              href={href('/tareas')}
              onClick={() => setOpen(false)}
            >
              <Icon name="list" size={17} />
              <span>Tablero de tareas</span>
            </Link>

            <Link
              className={isActive('/cronograma') ? 'active' : ''}
              aria-current={isActive('/cronograma') ? 'page' : undefined}
              href={href('/cronograma')}
              onClick={() => setOpen(false)}
            >
              <Icon name="calendar" size={17} />
              <span>Cronograma</span>
            </Link>

            <Link
              className={'nav-item-with-badge ' + (isActive('/alertas') ? 'active' : '')}
              aria-current={isActive('/alertas') ? 'page' : undefined}
              href={href('/alertas')}
              onClick={() => setOpen(false)}
            >
              <span className="nav-item-label">
                <Icon name="bell" size={17} />
                <span>Alertas</span>
              </span>
              {counts.alertCount > 0 && <span className="nav-badge nav-badge-warning">{counts.alertCount}</span>}
            </Link>

            {(preview || platformAdmin || canOpenModule(grants, 'reportes', organizationId)) && (
              <Link
                className={isActive('/reportes') ? 'active' : ''}
                aria-current={isActive('/reportes') ? 'page' : undefined}
                href={href('/reportes')}
                onClick={() => setOpen(false)}
              >
                <Icon name="reports" size={17} />
                <span>Reportes</span>
              </Link>
            )}
          </div>

          {/* GRUPO 3: MATERIALES */}
          {userCanSeeMaterials && (
            <div className="sidebar-nav-group">
              <span className="nav-caption">MATERIALES</span>

              <Link
                className={currentPath === '/materiales' ? 'active' : ''}
                aria-current={currentPath === '/materiales' ? 'page' : undefined}
                href={href('/materiales')}
                onClick={() => setOpen(false)}
              >
                <Icon name="materials" size={17} />
                <span>Inventario y kardex</span>
              </Link>

              <Link
                className={isActive('/materiales/compras') ? 'active' : ''}
                aria-current={isActive('/materiales/compras') ? 'page' : undefined}
                href={href('/materiales/compras')}
                onClick={() => setOpen(false)}
              >
                <Icon name="download" size={17} />
                <span>Ingresos</span>
              </Link>

              <Link
                className={isActive('/solicitudes') ? 'active' : ''}
                aria-current={isActive('/solicitudes') ? 'page' : undefined}
                href={href('/solicitudes')}
                onClick={() => setOpen(false)}
              >
                <Icon name="requests" size={17} />
                <span>Solicitudes y salidas</span>
              </Link>

              <Link
                className={isActive('/materiales/devoluciones') ? 'active' : ''}
                aria-current={isActive('/materiales/devoluciones') ? 'page' : undefined}
                href={href('/materiales/devoluciones')}
                onClick={() => setOpen(false)}
              >
                <Icon name="arrow" size={17} />
                <span>Devoluciones</span>
              </Link>

              <Link
                className={isActive('/materiales/ajustes') ? 'active' : ''}
                aria-current={isActive('/materiales/ajustes') ? 'page' : undefined}
                href={href('/materiales/ajustes')}
                onClick={() => setOpen(false)}
              >
                <Icon name="grid" size={17} />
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
                <Icon name="documents" size={17} />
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
                <Icon name="diagrams" size={17} />
                <span>Diagramas</span>
              </Link>
            )}

            {(preview ||
              platformAdmin ||
              canOpenModule(grants, 'administracion', organizationId)) && (
              <Link
                className={isActive('/administracion') ? 'active' : ''}
                aria-current={isActive('/administracion') ? 'page' : undefined}
                href={href('/administracion')}
                onClick={() => setOpen(false)}
              >
                <Icon name="administration" size={17} />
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
                <Icon name="administration" size={17} />
                <span>Administrar Nexo</span>
              </Link>
            )}
          </div>
        </nav>

        <div className="sidebar-bottom">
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

      <main className="main-content" inert={open}>
        <header className="topbar">
          <div className="breadcrumbs">
            <span>Espacio de trabajo</span>
            <span>/</span>
            <strong>{currentSectionTitle}</strong>
          </div>

          <div className="topbar-actions">
            <div className="topbar-org-pill">
              <Icon name="projects" size={14} />
              <select
                aria-label="Organización"
                value={organizationId}
                onChange={e => setOrganizationId(e.target.value)}
              >
                {organizations.length ? (
                  organizations.map(o => (
                    <option key={String(o.id)} value={String(o.id)}>
                      {String(o.name)}
                    </option>
                  ))
                ) : (
                  <option value="">Sin organización</option>
                )}
              </select>
            </div>

            <AppearanceSettings compact />
            <NotificationsCenter initial={notifications} connected={connected} onCounts={updateCounts} />
            <HelpCenterTrigger />

            {/* Menú desplegable de Mi Cuenta y Perfil estilo Facebook */}
            <div className="profile-menu-anchor" ref={profileRef}>
              <button
                type="button"
                className={'profile-menu-trigger ' + (profileOpen ? 'is-open' : '')}
                aria-label="Abrir menú de mi cuenta"
                aria-expanded={profileOpen}
                onClick={() => setProfileOpen(prev => !prev)}
              >
                <span className="fb-avatar-badge-wrap">
                  <span className="avatar">{initials}</span>
                  <span className="fb-avatar-chevron">
                    <Icon name="chevron" size={10} />
                  </span>
                </span>
                <span className="profile-trigger-info">
                  <strong>{userName}</strong>
                  <small>{subtitleText}</small>
                </span>
              </button>

              {profileOpen && (
                <div className="profile-menu-popover fb-profile-popover" role="menu" aria-label="Mi cuenta">
                  {/* Tarjeta flotante de perfil estilo Facebook */}
                  <div className="fb-profile-card">
                    <Link
                      href={connected ? '/perfil' : '/iniciar-sesion'}
                      className="fb-profile-card-main"
                      onClick={() => setProfileOpen(false)}
                    >
                      <span className="avatar profile-popover-avatar">{initials}</span>
                      <div className="profile-popover-meta">
                        <strong>{userName}</strong>
                        {userEmail && <small>{userEmail}</small>}
                        <span className="fb-profile-card-org">
                          {currentOrg?.name ? String(currentOrg.name) : 'Espacio de trabajo'}
                        </span>
                      </div>
                    </Link>
                    <div className="fb-profile-card-divider" />
                    <Link
                      href={connected ? '/perfil' : '/iniciar-sesion'}
                      className="fb-profile-card-action"
                      onClick={() => setProfileOpen(false)}
                    >
                      {connected ? 'Editar datos personales y nombre' : 'Iniciar sesión en Nexo'}
                    </Link>
                  </div>

                  <div className="profile-popover-section">
                    {connected && (
                      <Link
                        href="/perfil"
                        className={'profile-popover-item ' + (path === '/perfil' ? 'active' : '')}
                        onClick={() => setProfileOpen(false)}
                      >
                        <span className="fb-menu-icon-circle">
                          <Icon name="user" size={17} />
                        </span>
                        <div>
                          <span>Mi perfil</span>
                          <small>Nombres, apellidos y documento</small>
                        </div>
                      </Link>
                    )}

                    <div className="profile-popover-appearance">
                      <AppearanceSettings />
                    </div>
                  </div>

                  {connected && (
                    <div className="profile-popover-footer">
                      <form action={signOut}>
                        <button type="submit" className="profile-logout-button">
                          <span className="fb-menu-icon-circle fb-logout-icon">
                            <Icon name="logout" size={17} />
                          </span>
                          <span>Cerrar sesión</span>
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {ready && projects.length > 0 && <section className="workspace-project-context" aria-label="Contexto del proyecto">
          <Icon name="projects" size={20}/>
          <label><span>Proyecto activo</span><select aria-label="Proyecto activo" value={projectId} onChange={e => setProjectId(e.target.value)}><option value="all">Vista general de proyectos</option>{projects.map(project => <option key={String(project.id)} value={String(project.id)}>{String(project.name)}</option>)}</select></label>
          <Link className="button secondary small" href={href('/proyectos')}>Ver proyectos</Link>
        </section>}
        {children}
      </main>
    </div>
  );
}
