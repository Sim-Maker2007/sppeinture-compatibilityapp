import { NextResponse } from 'next/server';
import { aiConfig } from '@/lib/ai/openrouter';
import { extractProduct } from '@/lib/ai/tasks';
import { handler, jsonError, readJson } from '@/lib/api';
import { getProduct, setDatasheet, updateProduct } from '@/lib/db/queries';
import { fillEmptyFields, productInputSchema, productToInput } from '@/lib/domain/product-schema';
import { download, readDatasheet } from '@/lib/files';

/**
 * Fetch the product's datasheet from its link and store the text for search.
 * { aiFill: true } additionally lets the AI fill fields that are still empty
 * (existing values are never overwritten). For inactive products (usually
 * imported without a chemistry), it also proposes chemistry, category and use;
 * they stay inactive until someone checks and activates them.
 */
export const POST = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const body = await readJson(req);
  const product = await getProduct(id);
  if (!product) return jsonError('Product not found', 404);
  if (!product.datasheetUrl) return jsonError('This product has no datasheet link.', 400);

  let content;
  try {
    const d = await download(product.datasheetUrl);
    content = await readDatasheet(d.bytes, d.contentType);
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : 'Download failed.', 422);
  }
  if (!content.hasText) return jsonError('No readable text in the datasheet (scanned PDF?).', 422);
  await setDatasheet(id, content.file, content.text);

  let filled: string[] = [];
  let aiError: string | null = null;
  if (body.aiFill === true && aiConfig().enabled) {
    try {
      const { draft } = await extractProduct(content.text);
      const result = fillEmptyFields(productToInput(product), draft, { identity: !product.active });
      if (result.filled.length) {
        await updateProduct(id, productInputSchema.parse(result.input));
        filled = result.filled;
      }
    } catch (e) {
      aiError = e instanceof Error ? e.message : 'AI extraction failed.';
    }
  }
  return NextResponse.json({ ok: true, pages: content.pages, filled, aiError });
});
