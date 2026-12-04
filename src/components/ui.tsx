'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

// ---------------- Button ----------------
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'dark';
const variants: Record<Variant, string> = {
  primary: 'bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm',
  secondary: 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 hover:border-slate-300 shadow-sm',
  ghost: 'text-slate-600 hover:bg-slate-100',
  danger: 'bg-rose-600 text-white hover:bg-rose-700 shadow-sm',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm',
  dark: 'bg-slate-900 text-white hover:bg-slate-800 shadow-sm',
};
export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  ...p
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <button
      {...p}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition active:scale-[.98] disabled:opacity-45 disabled:pointer-events-none select-none whitespace-nowrap',
        size === 'sm' && 'h-8 px-3 text-[13px]',
        size === 'md' && 'h-10 px-4 text-sm',
        size === 'lg' && 'h-12 px-6 text-base',
        variants[variant],
        className,
      )}
    />
  );
}

// ---------------- Form ----------------
export function Field({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}
export const inputCls =
  'h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100';
export function Input(p: React.InputHTMLAttributes<HTMLInputElement> & { ref?: React.Ref<HTMLInputElement> }) {
  return <input autoComplete="off" {...p} className={cx(inputCls, !/(^|\s)w-/.test(p.className ?? '') && 'w-full', p.className)} />;
}
export { Select } from './Select';

// ---------------- Layout bits ----------------
export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cx('rounded-2xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(16,24,40,.04)]', className)}>{children}</div>;
}
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
export function Badge({ tone = 'slate', children, className }: { tone?: 'slate' | 'green' | 'amber' | 'red' | 'indigo' | 'blue' | 'pink'; children: React.ReactNode; className?: string }) {
  const t = {
    slate: 'bg-slate-100 text-slate-700',
    green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    amber: 'bg-amber-50 text-amber-800 ring-amber-200',
    red: 'bg-rose-50 text-rose-700 ring-rose-200',
    indigo: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
    blue: 'bg-sky-50 text-sky-700 ring-sky-200',
    pink: 'bg-pink-50 text-pink-700 ring-pink-200',
  }[tone];
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ring-transparent', t, className)}>{children}</span>;
}
export function GenderBadge({ g }: { g: string }) {
  if (g === 'Male') return <Badge tone="blue">Male</Badge>;
  if (g === 'Female') return <Badge tone="pink">Female</Badge>;
  if (g === 'Other') return <Badge tone="slate">Other</Badge>;
  return <span className="text-slate-400">—</span>;
}
export function Empty({ icon, title, text, action }: { icon: React.ReactNode; title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-slate-500">{icon}</div>
      <div className="text-base font-semibold text-slate-900">{title}</div>
      {text && <p className="mt-1 max-w-md text-sm text-slate-500">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded-md border border-slate-300 border-b-2 bg-white px-1.5 py-0.5 font-sans text-[11px] font-semibold text-slate-600">{children}</kbd>;
}

// ---------------- Modal ----------------
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  width = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px] animate-[fade_.12s_ease-out]" onMouseDown={onClose}>
      <div className={cx('w-full overflow-hidden rounded-2xl bg-white shadow-2xl animate-[pop_.14s_ease-out]', width)} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h3 className="text-lg font-bold text-slate-900">{title}</h3>
          <button className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-4">{footer}</div>}
      </div>
    </div>
  );
}

// ---------------- Toasts + confirm ----------------
type ToastKind = 'success' | 'error' | 'info' | 'warning';
interface ToastItem {
  id: number;
  kind: ToastKind;
  text: string;
  action?: { label: string; run: () => void };
}
interface ConfirmOpts {
  title: string;
  text?: React.ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  /** user must type this exact text to confirm */
  typeToConfirm?: string;
}
interface UICtx {
  toast: (kind: ToastKind, text: string, action?: ToastItem['action']) => void;
  confirm: (o: ConfirmOpts) => Promise<boolean>;
}
const UI = createContext<UICtx | null>(null);
export function useUI() {
  const c = useContext(UI);
  if (!c) throw new Error('UIProvider missing');
  return c;
}

export function UIProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [conf, setConf] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const [typed, setTyped] = useState('');
  const idRef = useRef(0);

  const toast = useCallback<UICtx['toast']>((kind, text, action) => {
    const id = ++idRef.current;
    setToasts((t) => [...t.slice(-3), { id, kind, text, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? 7000 : 3800);
  }, []);
  const confirm = useCallback<UICtx['confirm']>((o) => {
    setTyped('');
    return new Promise<boolean>((resolve) => setConf({ ...o, resolve }));
  }, []);
  const close = (v: boolean) => {
    conf?.resolve(v);
    setConf(null);
  };
  const canConfirm = !conf?.typeToConfirm || typed.trim() === conf.typeToConfirm;

  return (
    <UI.Provider value={{ toast, confirm }}>
      {children}
      <Modal
        open={!!conf}
        onClose={() => close(false)}
        title={
          <span className="flex items-center gap-2">
            {conf?.danger && <AlertTriangle className="text-rose-600" size={20} />}
            {conf?.title}
          </span>
        }
        width="max-w-md"
        footer={
          <>
            <Button onClick={() => close(false)}>Cancel</Button>
            <Button autoFocus={!conf?.typeToConfirm} variant={conf?.danger ? 'danger' : 'primary'} disabled={!canConfirm} onClick={() => close(true)}>
              {conf?.confirmLabel ?? 'Confirm'}
            </Button>
          </>
        }
      >
        <div className="text-sm leading-relaxed text-slate-600">{conf?.text}</div>
        {conf?.typeToConfirm && (
          <div className="mt-4">
            <div className="mb-1.5 text-[13px] text-slate-600">
              Type <b className="text-slate-900">{conf.typeToConfirm}</b> to confirm
            </div>
            <Input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && canConfirm && close(true)} />
          </div>
        )}
      </Modal>
      <div className="pointer-events-none fixed bottom-5 right-5 z-[60] flex w-[380px] flex-col gap-2">
        {toasts.map((t) => (
          <div key={t.id} className="pointer-events-auto flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-lg animate-[pop_.14s_ease-out]">
            {t.kind === 'success' && <CheckCircle2 className="mt-0.5 shrink-0 text-emerald-600" size={18} />}
            {t.kind === 'error' && <XCircle className="mt-0.5 shrink-0 text-rose-600" size={18} />}
            {t.kind === 'warning' && <AlertTriangle className="mt-0.5 shrink-0 text-amber-500" size={18} />}
            {t.kind === 'info' && <Info className="mt-0.5 shrink-0 text-indigo-600" size={18} />}
            <div className="flex-1 text-sm text-slate-800">{t.text}</div>
            {t.action && (
              <button
                className="text-sm font-semibold text-indigo-600 hover:underline"
                onClick={() => {
                  t.action!.run();
                  setToasts((x) => x.filter((y) => y.id !== t.id));
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </UI.Provider>
  );
}

// ---------------- Sound ----------------
let ctx: AudioContext | null = null;
export function beep(kind: 'ok' | 'warn' | 'error') {
  try {
    ctx = ctx ?? new AudioContext();
    const seq = kind === 'ok' ? [[1046, 0.09]] : kind === 'warn' ? [[660, 0.12], [880, 0.12]] : [[220, 0.15], [180, 0.2]];
    let t = ctx.currentTime;
    for (const [f, d] of seq) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      o.type = kind === 'error' ? 'square' : 'sine';
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + d);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + d);
      t += d + 0.03;
    }
  } catch {}
}
