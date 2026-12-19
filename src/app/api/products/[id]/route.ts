import { NextResponse } from 'next/server';
import { handler, jsonError, readJson } from '@/lib/api';
import { deleteProduct, getProduct, updateProduct } from '@/lib/db/queries';
import { parseProductPayload } from '../payload';

type Ctx = { params: Promise<{ id: string }> };

export const GET = handler(async (_req: Request, ctx: Ctx) => {
  const p = await getProduct((await ctx.params).id);
  return p ? NextResponse.json(p) : jsonError('Product not found', 404);
});

export const PUT = handler(async (req: Request, ctx: Ctx) => {
  const { product, datasheet } = parseProductPayload(await readJson(req));
  const ok = await updateProduct((await ctx.params).id, product, datasheet);
  return ok ? NextResponse.json({ ok: true }) : jsonError('Product not found', 404);
});

export const DELETE = handler(async (_req: Request, ctx: Ctx) => {
  await deleteProduct((await ctx.params).id);
  return NextResponse.json({ ok: true });
});
