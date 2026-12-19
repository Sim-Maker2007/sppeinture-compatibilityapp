import type { Metadata } from 'next';
import { connection } from 'next/server';
import { Nav } from '@/components/Nav';
import { aiConfig } from '@/lib/ai/openrouter';
import './globals.css';

export const metadata: Metadata = {
  title: 'Paint Compatibility Advisor',
  description: 'Which paint system to use, on which substrate, in which conditions.',
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection(); // read env at request time, not build time
  const ai = aiConfig();
  const company = process.env.COMPANY_NAME || 'SP Peinture';
  return (
    <html lang="en">
      <body className="min-h-screen">
        <header className="bg-brand-900 text-white">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <div className="grid h-8 w-8 place-items-center rounded-lg bg-brand-500 text-sm font-black">✓</div>
              <div className="leading-tight">
                <div className="text-sm font-bold">Paint Compatibility Advisor</div>
                <div className="text-[11px] text-brand-200">{company} · internal tool</div>
              </div>
            </div>
            <Nav />
            <div className="ml-auto">
              {ai.enabled ? (
                <span className="rounded-full bg-emerald-400/15 px-2.5 py-1 text-[11px] font-medium text-emerald-200" title={ai.model}>
                  AI on · {ai.model.split('/').pop()}
                </span>
              ) : (
                <span
                  className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium text-brand-200"
                  title="Set OPENROUTER_API_KEY to enable AI features"
                >
                  AI off
                </span>
              )}
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
