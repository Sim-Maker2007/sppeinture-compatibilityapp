import { NextResponse } from 'next/server';
import { z } from 'zod';
import { parseJob } from '@/lib/ai/tasks';
import { handler, readJson } from '@/lib/api';
import { listSpaceTypes } from '@/lib/db/queries';
import { criteriaSchema } from '@/lib/domain/criteria';

export const POST = handler(async (req: Request) => {
  const body = await readJson(req);
  const description = z.string().trim().min(5).max(4000).parse(body.description);
  const current = criteriaSchema.parse(body.current);
  return NextResponse.json(await parseJob(description, current, await listSpaceTypes()));
});
