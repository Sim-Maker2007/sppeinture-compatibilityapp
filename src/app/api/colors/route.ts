import { NextResponse } from 'next/server';
import { handler } from '@/lib/api';
import { searchColors } from '@/lib/db/queries';

/** GET ?q=agreeable gray&brand=Sherwin-Williams → matching colours with LRV and heat estimates. */
export const GET = handler(async (req: Request) => {
  const url = new URL(req.url);
  const q = (url.searchParams.get('q') ?? '').slice(0, 80);
  return NextResponse.json(await searchColors(q, url.searchParams.get('brand')));
});
