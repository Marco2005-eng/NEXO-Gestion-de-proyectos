'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon } from '@/components/shared/icon';
import { FAQ_LIST, ROUTE_CONTEXT_HELP } from '../data/help-content';

type TabKey = 'context' | 'faq' | 'guide';

interface HelpCenterModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultTab?: TabKey;
}

const SIMPLE_STEPS = [
  {
    step: '1',
    title: 'Crea proyectos y arma tu equipo',
    desc: 'Organiza el trabajo por proyecto, define el presupuesto y asigna responsables.',
    href: '/proyectos',
    cta: 'Ir a Proyectos',
  },
  {
    step: '2',
    title: 'Gestiona tareas y avances',
    desc: 'En el Tablero de tareas puedes ver todas las tareas, filtrar "Mis tareas" o revisar entregas en "Por revisar".',
    href: '/tareas',
    cta: 'Ir a Tablero de tareas',
  },
  {
    step: '3',
    title: 'Controla materiales con respaldo',
    desc: 'Las compras se registran con comprobante, el stock físico se corrige en Ajustes y las salidas mediante Solicitudes.',
    href: '/materiales',
    cta: 'Ir a Inventario',
  },
  {
    step: '4',
    title: 'Atiende alertas y consulta reportes',
    desc: 'Las alertas y pendientes te llevan directo al registro que requiere tu atención. En Reportes exportas todo en CSV.',
    href: '/pendientes',
    cta: 'Ir a Pendientes',
  },
];

export function HelpCenterModal({ isOpen, onClose, defaultTab = 'context' }: HelpCenterModalProps) {
  const pathname = usePathname();
  const [activeTab, setActiveTab] = useState<TabKey>(defaultTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [faqCategory, setFaqCategory] = useState<string>('todos');
  const [expandedFaqId, setExpandedFaqId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) return;
    document.body.style.overflow = 'hidden';
    const t = setTimeout(() => searchInputRef.current?.focus(), 120);
    return () => {
      clearTimeout(t);
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const currentContextHelp = useMemo(() => {
    const cleanPath = pathname.split('?')[0];
    if (ROUTE_CONTEXT_HELP[cleanPath]) return ROUTE_CONTEXT_HELP[cleanPath];
    if (cleanPath.startsWith('/tareas')) return ROUTE_CONTEXT_HELP['/tareas'];
    if (cleanPath.startsWith('/proyectos')) return ROUTE_CONTEXT_HELP['/proyectos'];
    if (cleanPath.startsWith('/materiales')) return ROUTE_CONTEXT_HELP['/materiales'];
    return ROUTE_CONTEXT_HELP['/'];
  }, [pathname]);

  const filteredFaqs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return FAQ_LIST.filter(item => {
      const matchCat = faqCategory === 'todos' || item.category === faqCategory;
      if (!matchCat) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.keywords.some(k => k.toLowerCase().includes(q))
      );
    });
  }, [searchQuery, faqCategory]);

  if (!isOpen) return null;

  return (
    <div className="help-modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="help-modal-container"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={e => e.stopPropagation()}
      >
        <header className="help-modal-header">
          <div className="help-modal-header-info">
            <span className="help-badge-pill">
              <Icon name="help" size={14} />
              <span>Ayuda rápida</span>
            </span>
            <h2 id={titleId} className="help-modal-title">
              Centro de Ayuda
            </h2>
            <p className="help-modal-subtitle">
              Guía simple de la pantalla actual y respuestas rápidas a tus dudas.
            </p>
          </div>

          <button
            type="button"
            className="help-close-button icon-button"
            onClick={onClose}
            aria-label="Cerrar centro de ayuda"
          >
            <Icon name="close" size={20} />
          </button>
        </header>

        <div className="help-search-bar-wrap">
          <Icon name="search" size={18} className="help-search-icon" />
          <input
            ref={searchInputRef}
            type="search"
            className="help-search-input"
            placeholder="Buscar duda rápida (ej. actualizar material, stock, aprobar, tareas...)"
            value={searchQuery}
            onChange={e => {
              setSearchQuery(e.target.value);
              if (e.target.value.trim() && activeTab !== 'faq') {
                setActiveTab('faq');
              }
            }}
          />
          {searchQuery && (
            <button
              type="button"
              className="help-search-clear"
              onClick={() => setSearchQuery('')}
              aria-label="Limpiar búsqueda"
            >
              ×
            </button>
          )}
        </div>

        <nav className="help-tabs-nav" aria-label="Secciones de ayuda">
          <button
            type="button"
            className={'help-tab-btn ' + (activeTab === 'context' ? 'active' : '')}
            onClick={() => setActiveTab('context')}
          >
            <Icon name="compass" size={16} />
            <span>Esta pantalla</span>
          </button>

          <button
            type="button"
            className={'help-tab-btn ' + (activeTab === 'faq' ? 'active' : '')}
            onClick={() => setActiveTab('faq')}
          >
            <Icon name="help" size={16} />
            <span>Preguntas rápidas ({filteredFaqs.length})</span>
          </button>

          <button
            type="button"
            className={'help-tab-btn ' + (activeTab === 'guide' ? 'active' : '')}
            onClick={() => setActiveTab('guide')}
          >
            <Icon name="sparkles" size={16} />
            <span>¿Cómo funciona Nexo?</span>
          </button>
        </nav>

        <div className="help-modal-body">
          {activeTab === 'context' && (
            <div className="help-context-view">
              <div className="help-context-hero">
                <div>
                  <span className="help-context-tag">Estás viendo</span>
                  <h3>{currentContextHelp.title}</h3>
                  <p>{currentContextHelp.description}</p>
                </div>
              </div>

              <div className="help-context-grid">
                <div className="help-context-card">
                  <h4>
                    <Icon name="check" size={16} />
                    <span>¿Qué puedes hacer aquí?</span>
                  </h4>
                  <ul>
                    {currentContextHelp.keyActions.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>

                {currentContextHelp.tip && (
                  <div className="help-context-card">
                    <h4>
                      <Icon name="lightbulb" size={16} />
                      <span>Recomendación</span>
                    </h4>
                    <p style={{ margin: 0, lineHeight: 1.5 }}>{currentContextHelp.tip}</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'faq' && (
            <div className="help-faq-view">
              <div className="help-faq-categories">
                {[
                  ['todos', 'Todas'],
                  ['inicio', 'Inicio'],
                  ['tareas', 'Tareas'],
                  ['materiales', 'Materiales'],
                  ['aprobaciones', 'Aprobaciones'],
                  ['sistema', 'Sistema'],
                ].map(([cat, label]) => (
                  <button
                    key={cat}
                    type="button"
                    className={'help-faq-cat-pill ' + (faqCategory === cat ? 'active' : '')}
                    onClick={() => setFaqCategory(cat)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {filteredFaqs.length === 0 ? (
                <div className="help-empty-search">
                  <Icon name="search" size={28} />
                  <h4>Sin resultados para &ldquo;{searchQuery}&rdquo;</h4>
                  <p>Prueba con palabras simples como &ldquo;stock&rdquo;, &ldquo;material&rdquo;, &ldquo;compra&rdquo; o &ldquo;tarea&rdquo;.</p>
                </div>
              ) : (
                <div className="help-faq-list">
                  {filteredFaqs.map(item => {
                    const isExpanded = expandedFaqId === item.id || searchQuery.trim().length > 0;
                    return (
                      <div key={item.id} className={'help-faq-card ' + (isExpanded ? 'is-expanded' : '')}>
                        <button
                          type="button"
                          className="help-faq-question-btn"
                          aria-expanded={isExpanded}
                          onClick={() => setExpandedFaqId(isExpanded && !searchQuery ? null : item.id)}
                        >
                          <span className="help-faq-q-text">
                            <span className="help-q-mark">?</span>
                            <strong>{item.question}</strong>
                          </span>
                          <span className={'help-faq-chevron ' + (isExpanded ? 'rotate' : '')}>
                            <Icon name="arrow" size={16} />
                          </span>
                        </button>

                        {isExpanded && (
                          <div className="help-faq-answer-body">
                            <p>{item.answer}</p>
                            {item.routeLink && (
                              <div className="help-faq-link-row">
                                <Link
                                  href={item.routeLink.replace('?vista=mias', '')}
                                  className="button secondary small"
                                  onClick={onClose}
                                >
                                  <span>{item.routeLabel || 'Ir al módulo'}</span>
                                  <Icon name="arrow" size={14} />
                                </Link>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'guide' && (
            <div className="help-scenarios-grid">
              {SIMPLE_STEPS.map(item => (
                <div key={item.step} className="help-scenario-card">
                  <div className="help-scenario-header">
                    <span className="request-step">{item.step}</span>
                    <h4>{item.title}</h4>
                  </div>
                  <p className="muted" style={{ margin: 0, lineHeight: 1.5 }}>{item.desc}</p>
                  <Link href={item.href} className="help-scenario-cta" onClick={onClose}>
                    <span>{item.cta}</span>
                    <Icon name="arrow" size={15} />
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>

        <footer className="help-modal-footer">
          <span className="help-footer-hint">
            Atajo: presiona <kbd>?</kbd> para abrir o <kbd>Esc</kbd> para cerrar.
          </span>
          <button type="button" className="button primary" onClick={onClose}>
            Entendido
          </button>
        </footer>
      </div>
    </div>
  );
}

/**
 * Componente flotante y botón en Topbar integrado
 */
export function HelpCenterTrigger({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [floatingMinimized, setFloatingMinimized] = useState(false);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const activeEl = document.activeElement;
      const isInput =
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement ||
        activeEl instanceof HTMLSelectElement;

      if ((e.key === '?' || e.key === 'F1') && !isInput) {
        e.preventDefault();
        setIsOpen(prev => !prev);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <>
      <button
        type="button"
        className="topbar-help-button"
        onClick={() => setIsOpen(true)}
        aria-label="Abrir centro de ayuda"
        title="Centro de ayuda (Atajo: ?)"
      >
        <span className="topbar-help-icon-circle">
          <Icon name="help" size={15} />
        </span>
        <span className="topbar-help-label">Ayuda</span>
        <span className="help-kbd-tag">?</span>
      </button>

      {!floatingMinimized ? (
        <div className="floating-help-widget" role="complementary" aria-label="Asistente de ayuda">
          <button
            type="button"
            className="floating-help-btn"
            onClick={() => setIsOpen(true)}
            aria-label="Abrir ayuda rápida"
          >
            <Icon name="help" size={18} />
            <span className="floating-help-text">Ayuda rápida</span>
          </button>
          <button
            type="button"
            className="floating-help-close"
            onClick={() => setFloatingMinimized(true)}
            title="Minimizar botón de ayuda"
            aria-label="Minimizar botón flotante"
          >
            ×
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="floating-help-min-btn"
          onClick={() => {
            setFloatingMinimized(false);
            setIsOpen(true);
          }}
          title="Abrir ayuda (?)"
          aria-label="Abrir ayuda"
        >
          <Icon name="help" size={20} />
        </button>
      )}

      <HelpCenterModal isOpen={isOpen} onClose={() => setIsOpen(false)} />
    </>
  );
}
