import { NextResponse } from 'next/server';
import { handler, jsonError } from '@/lib/api';
import { applyPackage } from '@/lib/db/queries';
import { convertPackage, unzipPackage } from '@/lib/import/package';

const MAX_ZIP_BYTES = 30 * 1024 * 1024;

/**
 * Import or refresh a datasheet data package (paint_compat_db.zip).
 * Products are matched by the package's product ids; on refresh your price,
 * ratings, notes, active flag, category, chemistry and use are kept.
 */
export const POST = handler(async (req: Request) => {
  const form = await req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) return jsonError('No file uploaded.');
  if (file.size > MAX_ZIP_BYTES) return jsonError('The zip is larger than 30 MB.');
  let converted;
  try {
    converted = convertPackage(unzipPackage(new Uint8Array(await file.arrayBuffer())));
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : 'Could not read the package.', 400);
  }
  if (converted.products.length === 0) return jsonError('The package contains no products.', 400);
  const result = await applyPackage(converted.products);
  return NextResponse.json({ ...result, report: converted.report });
});
