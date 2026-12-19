import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler, jsonError, readJson } from '@/lib/api';
import { applyImport, listImportKeys } from '@/lib/db/queries';
import { parseProductCsv, planImport } from '@/lib/import/products-csv';

/**
 * Import products from CSV.
 * { csv, commit: false } → preview of what would happen (nothing saved)
 * { csv, commit: true }  → apply (the CSV is re-read on the server, the preview is not trusted)
 */
export const POST = handler(async (req: Request) => {
  const body = await readJson(req);
  const csv = z.string().max(10_000_000, 'CSV is larger than 10 MB').parse(body.csv);
  const commit = body.commit === true;

  const parsed = parseProductCsv(csv);
  if (parsed.errors.length) return jsonError(parsed.errors.join(' '), 400);
  const plan = planImport(parsed.rows, await listImportKeys());

  const counts = {
    create: plan.filter((r) => r.action === 'create').length,
    update: plan.filter((r) => r.action === 'update' && r.changes.length > 0).length,
    unchanged: plan.filter((r) => r.action === 'update' && r.changes.length === 0).length,
    skip: plan.filter((r) => r.action === 'skip').length,
    review: plan.filter((r) => r.action === 'create' && r.needsReview.length > 0).length,
  };

  if (!commit) {
    return NextResponse.json({
      counts,
      columns: parsed.columns,
      ignoredColumns: parsed.ignoredColumns,
      rows: plan.map((r) => ({
        line: r.line,
        brand: r.brand,
        name: r.name,
        action: r.action,
        targetName: r.targetName,
        changes: r.changes,
        needsReview: r.needsReview,
        errors: r.errors,
        warnings: r.warnings,
        interpreted: r.interpreted,
      })),
    });
  }
  return NextResponse.json({ counts, summary: await applyImport(plan) });
});
