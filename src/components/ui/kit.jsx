/**
 * The shared kit (phase 0 of docs/system-plan.md).
 *
 * One look for the things every screen repeats: a button, a status chip, a panel, the search/filter bar,
 * the file card and row, and the step bar. Every colour comes from a token, so a theme change reaches all
 * of them. Styles live in src/ui-kit.css under the `k-` prefix.
 *
 * New screens use these. Old screens move over as they are touched.
 */
import { useState, useRef, useEffect } from 'react';
import Modal from './Modal.jsx';
import { KIND, sizeText, dateText } from './FileViewer.jsx';

const cx = (...a) => a.filter(Boolean).join(' ');
const Icon = ({ name, size }) => (
  <span className="material-icons-round k-ico" aria-hidden="true" style={size ? { fontSize: size } : undefined}>{name}</span>
);

/* ── Button ─────────────────────────────────────────────────────────────── */
/** kind: primary | secondary | quiet | danger. size: md | sm. `icon` shows before the label. */
export function Button({ kind = 'secondary', size = 'md', icon, iconAfter, children, className, type = 'button', ...rest }) {
  return (
    <button type={type} className={cx('k-btn', `k-btn-${kind}`, size === 'sm' && 'k-btn-sm', className)} {...rest}>
      {icon && <Icon name={icon} />}
      {children && <span>{children}</span>}
      {iconAfter && <Icon name={iconAfter} />}
    </button>
  );
}

export function IconButton({ icon, label, className, ...rest }) {
  return (
    <button type="button" className={cx('k-iconbtn', className)} aria-label={label} title={label} {...rest}>
      <Icon name={icon} />
    </button>
  );
}

/** A "…" menu for the less-used actions of a row or header. items: [{label, icon, onClick, danger}] */
export function MoreMenu({ items, label = 'More actions' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const off = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', off);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <span className="k-more" ref={ref}>
      <IconButton icon="more_horiz" label={label} aria-expanded={open} onClick={() => setOpen(o => !o)} />
      {open && (
        <div className="k-menu" role="menu">
          {items.filter(Boolean).map((it) => (
            <button key={it.label} role="menuitem" type="button" className={cx('k-menu-item', it.danger && 'is-danger')}
              onClick={() => { setOpen(false); it.onClick?.(); }}>
              {it.icon && <Icon name={it.icon} />}{it.label}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

/* ── Status chip ────────────────────────────────────────────────────────── */
/** The status words used across the app. Always an icon and a word; colour is never the only signal. */
export const STATUS = {
  ready:     { label: 'Ready',      icon: 'check_circle',   tone: 'ok' },
  missing:   { label: 'Missing',    icon: 'error',          tone: 'bad' },
  expiring:  { label: 'Expiring',   icon: 'schedule',       tone: 'warn' },
  expired:   { label: 'Expired',    icon: 'event_busy',     tone: 'bad' },
  draft:     { label: 'Draft',      icon: 'edit_note',      tone: 'neutral' },
  approved:  { label: 'Approved',   icon: 'verified',       tone: 'info' },
  notneeded: { label: 'Not needed', icon: 'remove_circle',  tone: 'muted' },
};

/** Status of a document by its end date. `soon` is how many days count as "expiring". */
export function statusFromDates({ present = true, endsOn, soon = 60, today = new Date() } = {}) {
  if (!present) return 'missing';
  if (!endsOn) return 'ready';
  const days = Math.floor((new Date(endsOn) - today) / 86400000);
  if (days < 0) return 'expired';
  return days <= soon ? 'expiring' : 'ready';
}

export function StatusChip({ status, children, title }) {
  const s = STATUS[status] || STATUS.draft;
  return (
    <span className={cx('k-chip', `k-chip-${s.tone}`)} title={title}>
      <Icon name={s.icon} />{children || s.label}
    </span>
  );
}

/* ── Panel ──────────────────────────────────────────────────────────────── */
export function Panel({ title, sub, actions, children, flush, className }) {
  return (
    <section className={cx('k-panel', className)}>
      {(title || actions) && (
        <header className="k-panel-head">
          <div className="k-panel-titles">
            {title && <h2 className="k-panel-title">{title}</h2>}
            {sub && <div className="k-panel-sub">{sub}</div>}
          </div>
          {actions && <div className="k-actions">{actions}</div>}
        </header>
      )}
      <div className={flush ? 'k-panel-body is-flush' : 'k-panel-body'}>{children}</div>
    </section>
  );
}

/* ── Toolbar ────────────────────────────────────────────────────────────── */
/**
 * The row under a page header: search on the left, filter chips, then the layout toggle and extra actions.
 * filters: [{id, label, count}]; layout: 'grid' | 'list'.
 */
export function Toolbar({ search, onSearch, placeholder = 'Search', filters, filter, onFilter, layout, onLayout, children }) {
  return (
    <div className="k-toolbar" role="toolbar">
      {onSearch && (
        <label className="k-search">
          <Icon name="search" />
          <input value={search || ''} onChange={(e) => onSearch(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
        </label>
      )}
      {filters && (
        <div className="k-filters" role="group" aria-label="Filter">
          {filters.map((f) => (
            <button key={f.id} type="button" aria-pressed={filter === f.id}
              className={cx('k-filter', filter === f.id && 'is-on')} onClick={() => onFilter?.(f.id)}>
              {f.label}{f.count != null && <span className="k-filter-n">{f.count}</span>}
            </button>
          ))}
        </div>
      )}
      <div className="k-toolbar-end">
        {children}
        {onLayout && (
          <div className="k-seg" role="group" aria-label="Layout">
            {['grid', 'list'].map((l) => (
              <button key={l} type="button" aria-pressed={layout === l} aria-label={l === 'grid' ? 'Grid' : 'List'}
                className={cx('k-seg-btn', layout === l && 'is-on')} onClick={() => onLayout(l)}>
                <Icon name={l === 'grid' ? 'grid_view' : 'view_list'} />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Files ──────────────────────────────────────────────────────────────── */
/** A file in a grid. `thumb` is an optional image URL; `status` an optional StatusChip key. */
export function FileCard({ file, name, meta, status, onOpen, actions, thumb }) {
  const label = name || file?.file_name || file?.name || 'File';
  const kind = KIND(label);
  return (
    <div className="k-filecard">
      <button type="button" className="k-filecard-open" onClick={onOpen} aria-label={`Open ${label}`}>
        <span className="k-filecard-thumb" style={{ '--k-kind': kind.color }}>
          {thumb ? <img src={thumb} alt="" loading="lazy" /> : <Icon name={kind.icon} size={34} />}
          <span className="k-filecard-tag">{kind.label}</span>
        </span>
      </button>
      <div className="k-filecard-foot">
        <div className="k-filecard-text">
          <div className="k-filecard-name" title={label}>{label}</div>
          <div className="k-filecard-meta">{meta || [sizeText(file?.file_size), dateText(file?.created_at)].filter(Boolean).join(' · ')}</div>
        </div>
        {actions}
      </div>
      {status && <div className="k-filecard-status"><StatusChip status={status} /></div>}
    </div>
  );
}

/** A file in a list. */
export function FileRow({ file, name, meta, status, onOpen, actions }) {
  const label = name || file?.file_name || file?.name || 'File';
  const kind = KIND(label);
  return (
    <div className="k-filerow">
      <button type="button" className="k-filerow-open" onClick={onOpen}>
        <span className="k-filerow-ico" style={{ color: kind.color }}><Icon name={kind.icon} /></span>
        <span className="k-filerow-name" title={label}>{label}</span>
      </button>
      <span className="k-filerow-meta">{meta || [sizeText(file?.file_size), dateText(file?.created_at)].filter(Boolean).join(' · ')}</span>
      {status && <StatusChip status={status} />}
      <span className="k-actions">{actions}</span>
    </div>
  );
}

/** The dashed "add" target at the end of a grid or list. */
export function AddTile({ label = 'Add file', onClick, onFiles, accept, multiple = true }) {
  const input = useRef(null);
  return (
    <>
      <button type="button" className="k-addtile" onClick={() => (onFiles ? input.current?.click() : onClick?.())}>
        <Icon name="add" size={26} /><span>{label}</span>
      </button>
      {onFiles && (
        <input ref={input} type="file" hidden accept={accept} multiple={multiple}
          onChange={(e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) onFiles(f); }} />
      )}
    </>
  );
}

/* ── Stepper ────────────────────────────────────────────────────────────── */
/** steps: [{id, label, sum, done, disabled}]. Done steps show a tick; the current one is filled. */
export function Stepper({ steps, current, onStep }) {
  return (
    <ol className="k-stepper" aria-label="Steps">
      {steps.map((s, i) => (
        <li key={s.id} className="k-step-li">
          <button type="button" disabled={s.disabled} aria-current={current === s.id ? 'step' : undefined}
            className={cx('k-step', current === s.id && 'is-current', s.done && 'is-done')} onClick={() => onStep?.(s.id)}>
            <span className="k-step-n">{s.done && current !== s.id ? <Icon name="check" size={16} /> : i + 1}</span>
            <span className="k-step-text">
              <span className="k-step-label">{s.label}</span>
              {s.sum && <span className="k-step-sum">{s.sum}</span>}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/* ── Dialog ─────────────────────────────────────────────────────────────── */
/** A dialog with a standard footer: Cancel on the left of the primary action. Built on Modal (keeps its unsaved-changes guard). */
export function Dialog({ title, onClose, onSubmit, submitLabel = 'Save', submitDisabled, busy, danger, extra, children, size, guard }) {
  return (
    <Modal title={title} onClose={onClose} size={size} guard={guard}
      footer={(
        <>
          {extra}
          <span style={{ flex: 1 }} />
          <Button kind="quiet" onClick={onClose}>Cancel</Button>
          {onSubmit && (
            <Button kind={danger ? 'danger' : 'primary'} onClick={onSubmit} disabled={submitDisabled || busy}>
              {busy ? 'Working…' : submitLabel}
            </Button>
          )}
        </>
      )}>
      {children}
    </Modal>
  );
}
