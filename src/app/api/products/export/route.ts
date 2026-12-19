import { handler } from '@/lib/api';
import { listProducts } from '@/lib/db/queries';
import { productsToCsv, templateCsv } from '@/lib/import/products-csv';

/** GET → whole catalogue as CSV · GET ?template=1 → empty template with an example row. */
export const GET = handler(async (req: Request) => {
  const template = new URL(req.url).searchParams.get('template') === '1';
  const csv = template ? templateCsv() : productsToCsv(await listProducts());
  const date = new Date().toISOString().slice(0, 10);
  return new Response('\uFEFF' + csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${template ? 'product-import-template' : `products-${date}`}.csv"`,
    },
  });
});
