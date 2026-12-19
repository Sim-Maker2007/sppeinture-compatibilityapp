'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Alert, apiFetch, Markdown, Spinner } from './ui';

interface Source {
  n: number;
  kind: 'datasheet' | 'rule' | 'guide';
  title: string;
  productId?: string;
  text: string;
}

const EXAMPLES = [
  'Which of our primers block tannin bleed on cedar?',
  'Can I put latex over old oil-based paint on exterior trim?',
  'Quel produit appliquer à 5 °C en novembre sur du fibrociment?',
  'What is the recoat time of our elastomeric coating in cold weather?',
  'Pourquoi la peinture cloque sur le revêtement de bois?',
];

export function AskPanel({ aiEnabled, passageCount }: { aiEnabled: boolean; passageCount: number }) {
  const [question, setQuestion] = useState('');
  const [lang, setLang] = useState<'auto' | 'en' | 'fr'>('auto');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ q: string; answer: string; sources: Source[] } | null>(null);

  async function ask(q = question) {
    if (q.trim().length < 3) return;
    setQuestion(q);
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ answer: string; sources: Source[] }>('/api/ai/ask', { method: 'POST', json: { question: q, lang } });
      setResult({ q, ...res });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Ask the catalogue</h1>
        <p className="text-sm text-slate-500">
          Questions are answered from your product list, {passageCount} datasheet passages and the compatibility rules, with
          sources. For a full job recommendation with scores, use the <Link className="text-brand-600 underline" href="/">Advisor</Link>.
        </p>
      </div>
      {!aiEnabled && <Alert>AI is off. Set OPENROUTER_API_KEY in the server environment to use this page.</Alert>}
      {passageCount === 0 && aiEnabled && (
        <Alert tone="info">No datasheets uploaded yet: answers will rely on the product list and rules only.</Alert>
      )}

      <div className="card space-y-3 p-4">
        <textarea
          className="input min-h-24"
          placeholder="Ask anything about your products, e.g. which primer to use on galvanized railings…"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) ask();
          }}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary" disabled={!aiEnabled || busy || question.trim().length < 3} onClick={() => ask()}>
            {busy && <Spinner />} Ask
          </button>
          <select className="input w-auto py-1.5" value={lang} onChange={(e) => setLang(e.target.value as typeof lang)}>
            <option value="auto">Answer in the question&apos;s language</option>
            <option value="en">English</option>
            <option value="fr">Français</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {EXAMPLES.map((ex) => (
            <button key={ex} type="button" className="chip" disabled={!aiEnabled || busy} onClick={() => ask(ex)}>
              {ex}
            </button>
          ))}
        </div>
      </div>

      {error && <Alert tone="error">{error}</Alert>}

      {result && (
        <div className="card space-y-4 p-4">
          <div className="text-xs font-semibold text-slate-400">Q: {result.q}</div>
          <Markdown>{result.answer}</Markdown>
          {result.sources.length > 0 && (
            <div className="border-t border-slate-100 pt-3">
              <div className="label">Sources</div>
              <ol className="space-y-1.5 text-xs">
                {result.sources.map((s) => (
                  <li key={s.n}>
                    <details>
                      <summary className="cursor-pointer text-slate-600">
                        [{s.n}] {s.kind === 'rule' ? 'Rule: ' : s.kind === 'guide' ? 'Failure guide: ' : ''}
                        {s.productId ? (
                          <Link className="text-brand-600 hover:underline" href={`/products/${s.productId}`}>
                            {s.title}
                          </Link>
                        ) : (
                          s.title
                        )}
                      </summary>
                      <p className="mt-1 whitespace-pre-wrap rounded bg-slate-50 p-2 text-slate-500">{s.text}</p>
                    </details>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
