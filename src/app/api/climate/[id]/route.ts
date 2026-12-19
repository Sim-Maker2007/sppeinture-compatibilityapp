import { NextResponse } from 'next/server';
import { handler, jsonError } from '@/lib/api';
import { getStation } from '@/lib/db/queries';

/** Station summary + 12 months of climate normals. */
export const GET = handler(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const s = await getStation((await ctx.params).id);
  return s ? NextResponse.json(s) : jsonError('Station not found', 404);
});
