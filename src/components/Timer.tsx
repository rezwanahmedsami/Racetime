'use client';

import { useNow } from '@/lib/store';
import { cx } from './ui';

const p2 = (n: number) => String(n).padStart(2, '0');

/**
 * Large race clock. Hours:minutes:seconds in big digits with tenths smaller,
 * so it stays readable from a distance at the finish line.
 */
export function BigTimer({
  startMs,
  endMs,
  size = 'xl',
  tone = 'dark',
  tenths = true,
}: {
  startMs: number | null;
  endMs: number | null;
  size?: 'md' | 'lg' | 'xl' | 'tv';
  tone?: 'dark' | 'light';
  tenths?: boolean;
}) {
  const now = useNow(startMs && !endMs ? 50 : 1000);
  const el = startMs ? Math.max(0, (endMs ?? now) - startMs) : 0;
  const s = Math.floor(el / 1000);
  const main = `${p2(Math.floor(s / 3600))}:${p2(Math.floor((s % 3600) / 60))}:${p2(s % 60)}`;
  const t = Math.floor((el % 1000) / 100);
  const running = !!startMs && !endMs;
  const sizes = {
    md: 'text-[clamp(44px,5vw,64px)]',
    lg: 'text-[clamp(64px,8vw,120px)]',
    xl: 'text-[clamp(72px,9.2vw,168px)]',
    tv: 'text-[min(9.5vw,190px)]',
  }[size];
  const color =
    tone === 'dark'
      ? running
        ? 'text-white'
        : startMs
          ? 'text-slate-300'
          : 'text-slate-500'
      : running
        ? 'text-slate-900'
        : 'text-slate-400';
  return (
    <div className={cx('tnum flex items-baseline font-black leading-[0.9] tracking-[-0.02em]', sizes, color)}>
      <span>{main}</span>
      {tenths && <span className={cx('ml-[0.04em] text-[0.48em] font-extrabold', tone === 'dark' ? (running ? 'text-emerald-400' : 'text-slate-500') : 'text-indigo-500')}>.{t}</span>}
    </div>
  );
}
