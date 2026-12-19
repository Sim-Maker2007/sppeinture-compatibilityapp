'use client';

import { useEffect, useState } from 'react';
import { criteriaSchema, DEFAULT_CRITERIA } from '@/lib/domain/criteria';
import type { JobCriteria } from '@/lib/domain/types';
import type { Recommendation } from '@/lib/engine/recommend';
import { apiFetch } from '../ui';
import { JobForm } from './JobForm';
import { Results } from './Results';

const STORAGE_KEY = 'advisor.criteria.v1';

export function Advisor({ aiEnabled, referenceData }: { aiEnabled: boolean; referenceData: { colors: number; stations: number } }) {
  const [criteria, setCriteria] = useState<JobCriteria>(DEFAULT_CRITERIA);
  const [loaded, setLoaded] = useState(false);
  const [rec, setRec] = useState<Recommendation | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Restore the last job from this browser.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = criteriaSchema.safeParse(JSON.parse(saved));
        if (parsed.success) setCriteria(parsed.data);
      }
    } catch {
      /* ignore */
    }
    setLoaded(true);
  }, []);

  // Re-score whenever the job changes (debounced).
  useEffect(() => {
    if (!loaded) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(criteria));
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await apiFetch<Recommendation>('/api/recommend', { method: 'POST', json: { criteria }, signal: ctrl.signal });
        setRec(r);
        setError(null);
      } catch (e) {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 200);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [criteria, loaded]);

  return (
    <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
      <aside className="lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto lg:pr-1">
        <JobForm
          criteria={criteria}
          onChange={setCriteria}
          aiEnabled={aiEnabled}
          onReset={() => setCriteria(DEFAULT_CRITERIA)}
          referenceData={referenceData}
        />
      </aside>
      <section>
        <Results rec={rec} criteria={criteria} loading={loading} error={error} aiEnabled={aiEnabled} />
      </section>
    </div>
  );
}
