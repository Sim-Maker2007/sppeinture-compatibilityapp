import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler, readJson } from '@/lib/api';
import { resetRule, updateRule } from '@/lib/db/queries';
import { CHEMISTRIES, EXISTING_RULE_TARGETS, SUBSTRATES } from '@/lib/domain/types';

const keySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('substrate'), target: z.enum(SUBSTRATES), chemistry: z.enum(CHEMISTRIES) }),
  z.object({ kind: z.literal('existing'), target: z.enum(EXISTING_RULE_TARGETS), chemistry: z.enum(CHEMISTRIES) }),
]);

/** Edit one cell of a compatibility matrix. */
export const PUT = handler(async (req: Request) => {
  const body = await readJson(req);
  const key = keySchema.parse(body);
  const score = z.number().int().min(0).max(100).parse(body.score);
  const note = z.string().trim().max(1000).nullable().parse(body.note ?? null) || null;
  await updateRule(key.kind, key.target, key.chemistry, score, note);
  return NextResponse.json({ ok: true });
});

/** Reset one cell to the built-in default. */
export const DELETE = handler(async (req: Request) => {
  const key = keySchema.parse(await readJson(req));
  await resetRule(key.kind, key.target, key.chemistry);
  return NextResponse.json({ ok: true });
});
