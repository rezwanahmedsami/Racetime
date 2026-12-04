'use client';

import { Children, isValidElement, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
const ROW = 36;

interface Props {
  value: string | number;
  onChange: (e: { target: { value: string } }) => void;
  /** plain <option> elements */
  children: React.ReactNode;
  className?: string;
  size?: 'sm' | 'md';
  title?: string;
}

/** Custom dropdown that looks the same on Windows and macOS. */
export function Select({ value, onChange, children, className, size = 'md', title }: Props) {
  const options = Children.toArray(children).flatMap((c) => {
    if (!isValidElement<{ value?: string | number; children?: React.ReactNode }>(c)) return [];
    const label = Children.toArray(c.props.children).join('');
    return [{ value: String(c.props.value ?? label), label }];
  });
  const selected = options.findIndex((o) => o.value === String(value));
  const [pos, setPos] = useState<React.CSSProperties | null>(null);
  const [active, setActive] = useState(0);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const open = pos !== null;

  const show = () => {
    btn.current!.focus();
    const r = btn.current!.getBoundingClientRect();
    const height = Math.min(options.length * ROW + 12, 300);
    const up = r.bottom + height + 8 > window.innerHeight && r.top > height;
    const width = Math.max(r.width, 180);
    setActive(Math.max(0, selected));
    setPos({
      left: Math.max(8, Math.min(r.left, window.innerWidth - Math.max(width, 340) - 8)),
      minWidth: width,
      maxWidth: 340,
      ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }),
    });
  };
  const close = () => setPos(null);
  const pick = (i: number) => {
    close();
    btn.current?.focus();
    if (options[i] && options[i].value !== String(value)) onChange({ target: { value: options[i].value } });
  };

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const t = e.target as Node;
      if (!list.current?.contains(t) && !btn.current?.contains(t)) close();
    };
    window.addEventListener('mousedown', outside, true);
    window.addEventListener('scroll', outside, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('mousedown', outside, true);
      window.removeEventListener('scroll', outside, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  useLayoutEffect(() => {
    const el = list.current?.children[active] as HTMLElement | undefined;
    el?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey) return;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        show();
      }
      return;
    }
    if (e.key === 'Tab') return close();
    e.preventDefault();
    e.stopPropagation(); // Escape closes the menu, not the surrounding dialog
    if (e.key === 'Escape') close();
    else if (e.key === 'Enter' || e.key === ' ') pick(active);
    else if (e.key === 'ArrowDown') setActive((a) => Math.min(options.length - 1, a + 1));
    else if (e.key === 'ArrowUp') setActive((a) => Math.max(0, a - 1));
    else if (e.key === 'Home') setActive(0);
    else if (e.key === 'End') setActive(options.length - 1);
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        role="combobox"
        aria-expanded={open}
        title={title ?? options[selected]?.label}
        onClick={() => (open ? close() : show())}
        onKeyDown={onKey}
        className={cx(
          'inline-flex items-center justify-between gap-2 rounded-lg border bg-white text-left text-slate-800 outline-none transition hover:border-slate-300 focus-visible:border-indigo-500 focus-visible:ring-4 focus-visible:ring-indigo-100',
          size === 'sm' ? 'h-8 px-2.5 text-xs font-semibold' : 'h-10 px-3 text-sm',
          open ? 'border-indigo-500 ring-4 ring-indigo-100' : 'border-slate-200',
          !/(^|\s)w-/.test(className ?? '') && 'w-full',
          className,
        )}
      >
        <span className="min-w-0 flex-1 truncate">{options[selected]?.label ?? 'Select…'}</span>
        <ChevronDown size={size === 'sm' ? 14 : 16} className={cx('shrink-0 text-slate-400 transition-transform', open && 'rotate-180')} />
      </button>
      {open &&
        createPortal(
          <div
            ref={list}
            role="listbox"
            style={pos}
            onMouseDown={(e) => e.preventDefault()}
            className="fixed z-[70] max-h-[300px] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10 animate-[pop_.12s_ease-out]"
          >
            {options.map((o, i) => (
              <div
                key={o.value}
                role="option"
                aria-selected={i === selected}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(i)}
                className={cx(
                  'flex h-9 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-sm',
                  i === active && 'bg-indigo-50',
                  i === selected ? 'font-semibold text-indigo-700' : 'text-slate-700',
                )}
              >
                <span className="min-w-0 flex-1 truncate" title={o.label}>{o.label}</span>
                {i === selected && <Check size={15} className="shrink-0" />}
              </div>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
