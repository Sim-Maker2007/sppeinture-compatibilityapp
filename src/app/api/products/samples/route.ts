import { NextResponse } from 'next/server';
import { handler } from '@/lib/api';
import { deleteSampleProducts, restoreSampleProducts } from '@/lib/db/queries';

/** Remove all demo products. */
export const DELETE = handler(async () => NextResponse.json({ removed: await deleteSampleProducts() }));

/** Put the demo products back. */
export const POST = handler(async () => {
  await restoreSampleProducts();
  return NextResponse.json({ ok: true });
});
