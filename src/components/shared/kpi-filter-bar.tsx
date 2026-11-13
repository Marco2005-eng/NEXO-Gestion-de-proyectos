'use client';

import { Icon } from './icon';

export interface KpiFilterItem {
  key: string;
  label: string;
  count: number;
  icon?: string;
  accentColor?: string;
  activeBg?: string;
}

interface KpiFilterBarProps {
  items: KpiFilterItem[];
  selectedKey: string;
  onSelect: (key: string) => void;
}

/** Barra simple y reutilizable de tarjetas KPI que actúan como filtros. */
export function KpiFilterBar({ items, selectedKey, onSelect }: KpiFilterBarProps) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
        gap: 14,
        marginBottom: 20,
      }}
    >
      {items.map((item) => {
        const active = selectedKey === item.key;
        const accent = item.accentColor ?? 'var(--accent)';
        const bg = item.activeBg ?? 'var(--accent-light)';

        return (
          <button
            key={item.key}
            type="button"
            className="panel"
            style={{
              padding: '15px 18px',
              textAlign: 'left',
              border: active ? `2px solid ${accent}` : '1px solid var(--line, var(--border))',
              background: active ? bg : 'var(--surface, var(--card-bg, #fff))',
              borderRadius: 10,
              display: 'grid',
              gap: 6,
              cursor: 'pointer',
            }}
            onClick={() => onSelect(item.key)}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span
                className="muted"
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: item.accentColor ?? undefined,
                }}
              >
                {item.label}
              </span>
              {item.icon && <Icon name={item.icon} size={16} />}
            </div>
            <strong
              style={{
                fontSize: 24,
                fontWeight: 800,
                color: item.accentColor ?? (active ? 'var(--accent)' : 'inherit'),
              }}
            >
              {item.count}
            </strong>
          </button>
        );
      })}
    </div>
  );
}
