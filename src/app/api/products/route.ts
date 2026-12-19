import { NextResponse } from 'next/server';
import { handler, readJson } from '@/lib/api';
import { createProduct, listProducts } from '@/lib/db/queries';
import { parseProductPayload } from './payload';

export const GET = handler(async () => NextResponse.json(await listProducts()));

export const POST = handler(async (req: Request) => {
  const { product, datasheet } = parseProductPayload(await readJson(req));
  const id = await createProduct(product, datasheet);
  return NextResponse.json({ id }, { status: 201 });
});
