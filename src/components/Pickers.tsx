'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
const box = 'h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100';
const panel = 'fixed z-[70] rounded-xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10 animate-[pop_.12s_ease-out]';

/** Positions a floating panel next to its anchor and closes it on outside click, scroll or resize. */
function usePopup(height: number) {
  const anchor = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<React.CSSProperties | null>(null);
  const open = pos !== null;
  const close = () => setPos(null);
  const show = () => {
    const r = anchor.current!.getBoundingClientRect();
    const up = r.bottom + height + 8 > window.innerHeight && r.top > height;
    setPos({ left: r.left, minWidth: r.width, ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }) });
  };
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const t = e.target as Node;
      if (!pop.current?.contains(t) && !anchor.current?.contains(t)) close();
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
  return { anchor, pop, pos, open, show, close };
}

/** Free-text input with a custom suggestion list (replaces the native <datalist>). */
export function Combobox({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: string[] }) {
  const { anchor, pop, pos, open, show, close } = usePopup(240);
  const [active, setActive] = useState(-1);
  const [typed, setTyped] = useState(false);
  const q = value.trim().toLowerCase();
  const list = typed && q ? options.filter((o) => o.toLowerCase().includes(q)) : options;
  const visible = open && list.length > 0;

  const openList = () => {
    setActive(-1);
    setTyped(false);
    show();
  };
  const pick = (v: string) => {
    onChange(v);
    close();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Tab') return close();
    if (!visible) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        openList();
      }
      return;
    }
    if (e.key === 'ArrowDown') setActive((a) => Math.min(list.length - 1, a + 1));
    else if (e.key === 'ArrowUp') setActive((a) => Math.max(0, a - 1));
    else if (e.key === 'Escape') close();
    else if (e.key === 'Enter' && list[active]) pick(list[active]);
    else return; // plain Enter still submits the form
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div ref={anchor} className="relative">
      <input
        className={cx(box, 'pr-9')}
        autoComplete="off"
        value={value}
        onFocus={openList}
        onClick={() => !open && openList()}
        onChange={(e) => {
          onChange(e.target.value);
          setActive(-1);
          if (!open) show();
          setTyped(true);
        }}
        onKeyDown={onKey}
      />
      <ChevronDown size={16} className={cx('pointer-events-none absolute right-3 top-3 text-slate-400 transition-transform', visible && 'rotate-180')} />
      {visible &&
        createPortal(
          <div ref={pop} style={pos!} onMouseDown={(e) => e.preventDefault()} className={cx(panel, 'max-h-[220px] overflow-y-auto p-1.5')}>
            {list.map((o, i) => (
              <div
                key={o}
                onMouseEnter={() => setActive(i)}
                onClick={(e) => {
                  e.preventDefault();
                  pick(o);
                }}
                className={cx('flex h-9 cursor-pointer items-center rounded-lg px-2.5 text-sm', i === active && 'bg-indigo-50', o === value ? 'font-semibold text-indigo-700' : 'text-slate-700')}
              >
                {o}
              </div>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Calendar dropdown. Value is YYYY-MM-DD, same as a native date input. */
export function DatePicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { anchor, pop, pos, open, show, close } = usePopup(330);
  const btn = useRef<HTMLButtonElement>(null);
  const [month, setMonth] = useState(() => new Date());
  const selected = value ? new Date(`${value}T00:00:00`) : null;
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const move = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const toggle = () => {
    if (open) return close();
    btn.current?.focus(); // WebKit does not focus buttons on click
    setMonth(selected ?? new Date());
    show();
  };
  const pick = (d: Date) => {
    onChange(iso(d));
    close();
  };
  const nav = 'grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100';

  return (
    <div ref={anchor}>
      <button
        ref={btn}
        type="button"
        onClick={(e) => {
          e.preventDefault();
          toggle();
        }}
        onKeyDown={(e) => {
          if (open && e.key === 'Escape') {
            e.stopPropagation();
            close();
          }
          if (e.key === 'Tab') close();
        }}
        className={cx(box, 'flex items-center justify-between text-left')}
      >
        <span className={selected ? '' : 'text-slate-400'}>{selected ? selected.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Pick a date'}</span>
        <CalendarDays size={16} className="text-slate-400" />
      </button>
      {open &&
        createPortal(
          <div
            ref={pop}
            style={{ ...pos!, minWidth: 280 }}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => e.preventDefault()}
            className={cx(panel, 'w-[280px] p-3')}
          >
            <div className="mb-2 flex items-center justify-between">
              <button type="button" className={nav} onClick={() => move(-1)} aria-label="Previous month"><ChevronLeft size={16} /></button>
              <div className="text-sm font-bold text-slate-900">{month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</div>
              <button type="button" className={nav} onClick={() => move(1)} aria-label="Next month"><ChevronRight size={16} /></button>
            </div>
            <div className="grid grid-cols-7 gap-0.5 text-center">
              {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
                <div key={d} className="py-1 text-[11px] font-semibold text-slate-400">{d}</div>
              ))}
              {Array.from({ length: first.getDay() }, (_, i) => <div key={`e${i}`} />)}
              {Array.from({ length: days }, (_, i) => {
                const d = new Date(month.getFullYear(), month.getMonth(), i + 1);
                const on = value === iso(d);
                const today = iso(new Date()) === iso(d);
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => pick(d)}
                    className={cx('h-9 rounded-lg text-sm', on ? 'bg-indigo-600 font-bold text-white' : 'text-slate-700 hover:bg-indigo-50', !on && today && 'font-bold text-indigo-600 ring-1 ring-indigo-200')}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>
            <button type="button" onClick={() => pick(new Date())} className="mt-2 w-full rounded-lg py-1.5 text-sm font-semibold text-indigo-600 hover:bg-indigo-50">Today</button>
          </div>,
          document.body,
        )}
    </div>
  );
}
