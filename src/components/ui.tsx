'use client';

import type { ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';

export function scoreTone(score: number) {
  if (score >= 85) return { text: 'text-emerald-700', bg: 'bg-emerald-500', soft: 'bg-emerald-50 border-emerald-200', ring: '#10b981' };
  if (score >= 70) return { text: 'text-lime-700', bg: 'bg-lime-500', soft: 'bg-lime-50 border-lime-200', ring: '#84cc16' };
  if (score >= 55) return { text: 'text-amber-700', bg: 'bg-amber-500', soft: 'bg-amber-50 border-amber-200', ring: '#f59e0b' };
  return { text: 'text-red-700', bg: 'bg-red-500', soft: 'bg-red-50 border-red-200', ring: '#ef4444' };
}

export function ScoreRing({ score, size = 64 }: { score: number; size?: number }) {
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  const tone = scoreTone(score);
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} title={`Hold score ${score}%`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e2e8f0" strokeWidth={6} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={tone.ring}
          strokeWidth={6}
          strokeLinecap="round"
          strokeDasharray={`${(c * score) / 100} ${c}`}
        />
      </svg>
      <div className={`absolute inset-0 flex items-center justify-center font-bold ${tone.text}`} style={{ fontSize: size * 0.27 }}>
        {score}%
      </div>
    </div>
  );
}

export function ScorePill({ score }: { score: number }) {
  const tone = scoreTone(score);
  return (
    <span className={`inline-flex min-w-12 justify-center rounded-md border px-1.5 py-0.5 text-xs font-bold ${tone.soft} ${tone.text}`}>
      {score}%
    </span>
  );
}

export function Bar({ value }: { value: number }) {
  const tone = scoreTone(value);
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
      <div className={`h-full rounded-full ${tone.bg}`} style={{ width: `${Math.max(2, value)}%` }} />
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-400">{hint}</span>}
    </label>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex rounded-lg border border-slate-300 bg-slate-100 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition ${
            value === o.value ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Chip({ on, onClick, children, title }: { on: boolean; onClick: () => void; children: ReactNode; title?: string }) {
  return (
    <button type="button" title={title} onClick={onClick} className={`chip ${on ? 'chip-on' : ''}`}>
      {on && <span aria-hidden>✓</span>}
      {children}
    </button>
  );
}

export function Spinner({ className = '' }: { className?: string }) {
  return (
    <span
      className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`}
      aria-label="Loading"
    />
  );
}

export function Alert({ tone = 'warn', children }: { tone?: 'warn' | 'error' | 'info'; children: ReactNode }) {
  const cls =
    tone === 'error'
      ? 'border-red-200 bg-red-50 text-red-800'
      : tone === 'info'
        ? 'border-brand-200 bg-brand-50 text-brand-900'
        : 'border-amber-200 bg-amber-50 text-amber-900';
  return <div className={`rounded-lg border px-3 py-2 text-sm ${cls}`}>{children}</div>;
}

export function Markdown({ children }: { children: string }) {
  return (
    <div className="md">
      <ReactMarkdown>{children}</ReactMarkdown>
    </div>
  );
}

export function Badge({ children, tone = 'slate' }: { children: ReactNode; tone?: 'slate' | 'brand' | 'amber' }) {
  const cls =
    tone === 'brand'
      ? 'bg-brand-50 text-brand-700 border-brand-200'
      : tone === 'amber'
        ? 'bg-amber-50 text-amber-800 border-amber-200'
        : 'bg-slate-100 text-slate-600 border-slate-200';
  return <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium ${cls}`}>{children}</span>;
}

export async function apiFetch<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.json !== undefined ? { 'Content-Type': 'application/json', ...init?.headers } : init?.headers,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}
