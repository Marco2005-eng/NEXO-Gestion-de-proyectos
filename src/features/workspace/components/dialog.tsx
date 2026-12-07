'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/shared/icon';

export function Dialog({
  title,
  children,
  onClose,
  wide = false,
  className = '',
  printable = false,
  closeOnBackdrop = false,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  wide?: boolean;
  className?: string;
  printable?: boolean;
  closeOnBackdrop?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (printable) setPortalHost(document.body);
  }, [printable]);

  useEffect(() => {
    if (printable && !portalHost) return;
    const element = ref.current;
    element?.showModal();
    return () => element?.close();
  }, [printable, portalHost]);

  const content = (
    <dialog
      className={'dialog ' + (wide ? 'dialog-wide ' : '') + className + (printable ? ' print-document-dialog' : '')}
      ref={ref}
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
      onClick={
        closeOnBackdrop
          ? e => {
              if (e.target === e.currentTarget) {
                const r = e.currentTarget.getBoundingClientRect();
                if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
                  onClose();
                }
              }
            }
          : undefined
      }
    >
      <div className="dialog-head">
        <div>
          <span className="eyebrow">Nexo / espacio de trabajo</span>
          <h2>{title}</h2>
        </div>
        <button className="icon-button" type="button" onClick={onClose} aria-label="Cerrar ventana">
          <Icon name="close" />
        </button>
      </div>
      {children}
    </dialog>
  );
  return printable ? (portalHost ? createPortal(content, portalHost) : null) : content;
}
