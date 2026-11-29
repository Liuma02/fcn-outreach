import { Loader2, Upload, X } from 'lucide-react'
import {
  createContext, forwardRef, useCallback, useContext, useEffect, useRef, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from 'react'
import { titleCase } from '../../lib/format'

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ')
}

/* ---------- Surfaces ---------- */
export function Card({ children, className, strong, ...rest }: { children: ReactNode; className?: string; strong?: boolean } & React.HTMLAttributes<HTMLDivElement>) {
  return <div {...rest} className={cx(strong ? 'glass-strong' : 'glass', 'rounded-2xl', className)}>{children}</div>
}

export function CardHeader({ title, subtitle, action, icon }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
      <div className="flex items-start gap-3 min-w-0">
        {icon && <div className="mt-0.5 text-accent">{icon}</div>}
        <div className="min-w-0">
          <h3 className="font-semibold text-[15px] leading-tight">{title}</h3>
          {subtitle && <p className="text-xs text-navy-500 dark:text-navy-300 mt-0.5">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-6">
      <div>
        <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="text-sm text-navy-500 dark:text-navy-300 mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

/* ---------- Buttons ---------- */
type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success'
export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; loading?: boolean; icon?: ReactNode; size?: 'sm' | 'md' }>(
  function Button({ variant = 'secondary', loading, icon, size = 'md', className, children, disabled, ...rest }, ref) {
    const v: Record<BtnVariant, string> = {
      primary: 'bg-accent text-accent-fg hover:brightness-105 shadow-sm',
      secondary: 'glass hover:bg-white/80 dark:hover:bg-navy-700/60',
      ghost: 'hover:bg-navy-900/5 dark:hover:bg-white/10',
      danger: 'bg-red-600 text-white hover:bg-red-700',
      success: 'bg-emerald-600 text-white hover:bg-emerald-700',
    }
    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        {...rest}
        className={cx(
          'inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-all active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap',
          size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm',
          v[variant], className,
        )}
      >
        {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
        {children}
      </button>
    )
  },
)

/* ---------- Form controls ---------- */
const fieldCls = 'w-full rounded-xl border border-navy-900/10 dark:border-white/10 bg-white/70 dark:bg-navy-900/60 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent/40 focus:border-accent placeholder:text-navy-400 disabled:opacity-60'

export function Field({ label, hint, error, children, required, className }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode; required?: boolean; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="block text-xs font-medium text-navy-600 dark:text-navy-200 mb-1">{label}{required && <span className="text-red-500"> *</span>}</span>
      {children}
      {hint && !error && <span className="block text-[11px] text-navy-400 dark:text-navy-300 mt-1">{hint}</span>}
      {error && <span className="block text-[11px] text-red-600 dark:text-red-300 mt-1">{error}</span>}
    </label>
  )
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} {...p} className={cx(fieldCls, className)} />
})
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} rows={3} {...p} className={cx(fieldCls, 'resize-y', className)} />
})
export function Select({ className, options, placeholder, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[]; placeholder?: string }) {
  return (
    <select {...p} className={cx(fieldCls, className)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  )
}
export function Checkbox({ label, checked, onChange }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="inline-flex items-center gap-2 text-sm cursor-pointer select-none">
      <input type="checkbox" className="size-4 rounded accent-[var(--color-accent)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

/* ---------- Status ---------- */
const STATUS_STYLE: Record<string, string> = {
  pending: 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300',
  under_review: 'bg-sky-100 text-sky-800 dark:bg-sky-400/15 dark:text-sky-300',
  approved: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300',
  verified: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300',
  published: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300',
  held: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300',
  rejected: 'bg-red-100 text-red-800 dark:bg-red-400/15 dark:text-red-300',
  cancelled: 'bg-red-100 text-red-800 dark:bg-red-400/15 dark:text-red-300',
  voided: 'bg-navy-100 text-navy-600 dark:bg-white/10 dark:text-navy-200',
  reversed: 'bg-purple-100 text-purple-800 dark:bg-purple-400/15 dark:text-purple-300',
  scheduled: 'bg-navy-100 text-navy-700 dark:bg-white/10 dark:text-navy-100',
  rescheduled: 'bg-sky-100 text-sky-800 dark:bg-sky-400/15 dark:text-sky-300',
  draft: 'bg-navy-100 text-navy-700 dark:bg-white/10 dark:text-navy-100',
}
export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium', STATUS_STYLE[status] ?? STATUS_STYLE.draft, className)}>{titleCase(status)}</span>
}
export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium bg-navy-900/5 dark:bg-white/10', className)}>{children}</span>
}

/* ---------- Feedback ---------- */
export function Spinner({ label }: { label?: string }) {
  return <div className="flex items-center justify-center gap-2 py-10 text-sm text-navy-500"><Loader2 className="size-5 animate-spin" />{label ?? 'Loading…'}</div>
}
export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center text-center py-12 px-6">
      {icon && <div className="mb-3 text-navy-300 dark:text-navy-400">{icon}</div>}
      <p className="font-medium">{title}</p>
      {body && <p className="text-sm text-navy-500 dark:text-navy-300 mt-1 max-w-md">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
export function ErrorBox({ error }: { error: string | null | undefined }) {
  if (!error) return null
  return <div role="alert" className="rounded-xl border border-red-200 bg-red-50 text-red-800 dark:border-red-400/30 dark:bg-red-500/10 dark:text-red-200 px-3 py-2 text-sm">{error}</div>
}
export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' }) {
  return (
    <div className={cx('rounded-xl px-3 py-2 text-sm border', tone === 'warn'
      ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-200'
      : 'border-navy-200 bg-navy-50 text-navy-800 dark:border-white/10 dark:bg-white/5 dark:text-navy-100')}>{children}</div>
  )
}

/* ---------- Modal ---------- */
export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', h); document.body.style.overflow = '' }
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-navy-950/40 backdrop-blur-sm" onClick={onClose} />
      <div className={cx('relative glass-strong rounded-t-3xl sm:rounded-3xl w-full max-h-[92vh] flex flex-col', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <h2 className="font-semibold text-lg">{title}</h2>
          <button onClick={onClose} className="rounded-full p-1.5 hover:bg-navy-900/5 dark:hover:bg-white/10" aria-label="Close"><X className="size-5" /></button>
        </div>
        <div className="px-5 pb-5 overflow-y-auto">{children}</div>
        {footer && <div className="px-5 py-4 border-t border-navy-900/5 dark:border-white/10 flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  )
}

/** Prompt for a required reason (used for financial changes, rejections, cancellations). */
export function ReasonDialog({ open, title, label = 'Reason', confirmLabel = 'Confirm', danger, minLength = 3, onCancel, onConfirm, children }: {
  open: boolean; title: string; label?: string; confirmLabel?: string; danger?: boolean; minLength?: number
  onCancel: () => void; onConfirm: (reason: string) => Promise<void>; children?: ReactNode
}) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { if (open) { setReason(''); setErr(null) } }, [open])
  return (
    <Modal open={open} onClose={onCancel} title={title} footer={<>
      <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      <Button variant={danger ? 'danger' : 'primary'} loading={busy} disabled={reason.trim().length < minLength}
        onClick={async () => { setBusy(true); setErr(null); try { await onConfirm(reason.trim()) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) } }}>
        {confirmLabel}
      </Button>
    </>}>
      <div className="space-y-3">
        {children}
        <Field label={label} required hint={`At least ${minLength} characters. This is recorded permanently.`}>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
        <ErrorBox error={err} />
      </div>
    </Modal>
  )
}

/* ---------- Toasts ---------- */
type Toast = { id: number; text: string; tone: 'ok' | 'err' }
const ToastCtx = createContext<(text: string, tone?: 'ok' | 'err') => void>(() => {})
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([])
  const push = useCallback((text: string, tone: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random()
    setList((l) => [...l, { id, text, tone }])
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), tone === 'err' ? 7000 : 3500)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] flex flex-col gap-2 w-[min(92vw,420px)] no-print" aria-live="polite">
        {list.map((t) => (
          <div key={t.id} className={cx('glass-strong rounded-2xl px-4 py-3 text-sm shadow-lg border-l-4', t.tone === 'ok' ? 'border-l-emerald-500' : 'border-l-red-500')}>{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}
export const useToast = () => useContext(ToastCtx)

/* ---------- Tabs ---------- */
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { value: T; label: string; icon?: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="glass rounded-2xl p-1 inline-flex flex-wrap gap-1">
      {tabs.map((t) => (
        <button key={t.value} onClick={() => onChange(t.value)}
          className={cx('inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm transition-colors',
            value === t.value ? 'bg-accent text-accent-fg shadow-sm' : 'hover:bg-navy-900/5 dark:hover:bg-white/10')}>
          {t.icon}{t.label}
        </button>
      ))}
    </div>
  )
}

/* ---------- File picker ---------- */
export function FilePicker({ accept, multiple, onFiles, label = 'Choose files', hint, capture }: { accept: string; multiple?: boolean; onFiles: (f: File[]) => void; label?: string; hint?: string; capture?: boolean }) {
  const ref = useRef<HTMLInputElement>(null)
  const [drag, setDrag] = useState(false)
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); onFiles(Array.from(e.dataTransfer.files)) }}
      onClick={() => ref.current?.click()}
      className={cx('cursor-pointer rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-colors',
        drag ? 'border-accent bg-accent/5' : 'border-navy-900/10 dark:border-white/15 hover:border-accent/60')}
    >
      <Upload className="size-5 mx-auto mb-2 text-accent" />
      <p className="text-sm font-medium">{label}</p>
      <p className="text-xs text-navy-500 dark:text-navy-300 mt-0.5">{hint ?? 'Drag and drop or click to browse'}</p>
      <input ref={ref} type="file" hidden accept={accept} multiple={multiple} {...(capture ? { capture: 'environment' } : {})}
        onChange={(e) => { onFiles(Array.from(e.target.files ?? [])); e.target.value = '' }} />
    </div>
  )
}

export function StatCard({ label, value, icon, hint, tone }: { label: string; value: ReactNode; icon: ReactNode; hint?: ReactNode; tone?: 'gold' | 'navy' | 'green' | 'red' }) {
  const toneCls = { gold: 'text-gold-500 bg-gold-500/10', navy: 'text-navy-500 bg-navy-500/10 dark:text-navy-200', green: 'text-emerald-600 bg-emerald-500/10', red: 'text-red-600 bg-red-500/10' }[tone ?? 'navy']
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-navy-500 dark:text-navy-300">{label}</p>
        <div className={cx('rounded-xl p-2', toneCls)}>{icon}</div>
      </div>
      <p className="text-xl sm:text-2xl font-semibold tracking-tight mt-1 tabular-nums">{value}</p>
      {hint && <p className="text-[11px] text-navy-400 dark:text-navy-300 mt-1">{hint}</p>}
    </Card>
  )
}
