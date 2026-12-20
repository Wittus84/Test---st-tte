import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { ApiError } from '../api';

export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
}

export function Avatar({ name, size }: { name: string; size?: 'lg' }) {
  return <span className={`avatar ${size ?? ''}`} aria-hidden="true">{initials(name)}</span>;
}

export function Loading() {
  const { t } = useTranslation();
  return <div className="empty" role="status">{t('common.loading')}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

/** Shows an API error code as a translated message. */
export function ErrorText({ error }: { error: unknown }) {
  const { t } = useTranslation();
  if (!error) return null;
  const code = error instanceof ApiError ? error.code : 'server_error';
  return <div className="error" role="alert">{t(`errors.${code}`, { defaultValue: t('errors.server_error') })}</div>;
}

export function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>('input, select, textarea, button:not(.modal-close)');
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && ref.current) {
        const items = [...ref.current.querySelectorAll<HTMLElement>('a, button, input, select, textarea')].filter((el) => !el.hasAttribute('disabled'));
        if (!items.length) return;
        const [a, b] = [items[0], items[items.length - 1]];
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b.focus(); }
        else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus(); };
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref}>
        <div className="modal-head">
          <h2 id={titleId}>{title}</h2>
          <button className="icon-btn modal-close" onClick={onClose} aria-label={t('common.close')}><X size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/** A form inside a modal: Save and Cancel in the footer, errors at the top. */
export function FormModal({ title, onClose, onSubmit, busy, error, children, submitLabel }: {
  title: string; onClose: () => void; onSubmit: () => void; busy?: boolean; error?: unknown; children: ReactNode; submitLabel?: string;
}) {
  const { t } = useTranslation();
  const formId = useId();
  return (
    <Modal title={title} onClose={onClose} footer={<>
      <button type="button" className="btn secondary" onClick={onClose}>{t('common.cancel')}</button>
      <button type="submit" form={formId} className="btn" disabled={busy}>{submitLabel ?? t('common.save')}</button>
    </>}>
      <form id={formId} className="stack" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
        <ErrorText error={error} />
        <div className="form-grid">{children}</div>
      </form>
    </Modal>
  );
}

export function Field({ label, children, wide, hint }: { label: string; children: (id: string) => ReactNode; wide?: boolean; hint?: string }) {
  const id = useId();
  return (
    <div className={`field ${wide ? 'wide' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export function Select<T extends string>({ id, value, onChange, options, required }: {
  id?: string; value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; required?: boolean;
}) {
  return (
    <select id={id} className="input" value={value} required={required} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function Chips<T extends string>({ value, onChange, options, label }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string;
}) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className="chip" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}
