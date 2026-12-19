import { z } from 'zod';
import type { DatasheetPayload } from '@/lib/db/queries';
import { productInputSchema, type ProductInput } from '@/lib/domain/product-schema';
import { STORED_NAME } from '@/lib/files';

const datasheetSchema = z
  .object({
    text: z.string().max(1_000_000).nullable(),
    file: z.string().regex(STORED_NAME).nullable(),
  })
  .optional();

export function parseProductPayload(body: Record<string, unknown>): { product: ProductInput; datasheet?: DatasheetPayload } {
  const product = productInputSchema.parse(body.product);
  if (!product.interior && !product.exterior) {
    throw new z.ZodError([{ code: 'custom', path: ['interior'], message: 'Choose interior, exterior or both', input: product }]);
  }
  const datasheet = datasheetSchema.parse(body.datasheet ?? undefined);
  return { product, datasheet };
}
