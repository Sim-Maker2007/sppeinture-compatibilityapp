import { NextResponse } from 'next/server';
import { z } from 'zod';
import { aiConfig } from '@/lib/ai/openrouter';
import { extractProduct } from '@/lib/ai/tasks';
import { handler, jsonError, readJson } from '@/lib/api';
import { download, MAX_UPLOAD_BYTES, readDatasheet, type DatasheetContent } from '@/lib/files';

/**
 * Upload a datasheet PDF (multipart "file") or import one by URL (JSON {url}).
 * Returns the extracted text and, when AI is configured, a product draft for review.
 * Nothing is added to the catalogue until the user saves the product form.
 */
export const POST = handler(async (req: Request) => {
  let content: DatasheetContent;
  let sourceUrl: string | null = null;

  try {
    if ((req.headers.get('content-type') ?? '').includes('multipart/form-data')) {
      const form = await req.formData();
      const file = form.get('file');
      if (!(file instanceof File)) return jsonError('No file uploaded.');
      if (file.size > MAX_UPLOAD_BYTES) return jsonError('File is larger than 25 MB.');
      content = await readDatasheet(new Uint8Array(await file.arrayBuffer()));
    } else {
      const body = await readJson(req);
      sourceUrl = z.url().parse(body.url);
      const d = await download(sourceUrl);
      content = await readDatasheet(d.bytes, d.contentType);
    }
  } catch (e) {
    if (e instanceof z.ZodError) throw e;
    return jsonError(e instanceof Error ? e.message : 'Could not read the datasheet.', 400);
  }

  const { enabled } = aiConfig();
  let ai: Awaited<ReturnType<typeof extractProduct>> | null = null;
  let aiError: string | null = null;
  if (!content.hasText) {
    aiError = 'No readable text found (probably a scanned PDF). Fill in the form by hand, or find the text version of the datasheet.';
  } else if (enabled) {
    try {
      ai = await extractProduct(content.text);
    } catch (e) {
      aiError = e instanceof Error ? e.message : 'AI extraction failed.';
    }
  }

  return NextResponse.json({
    file: content.file,
    sourceUrl,
    pages: content.pages,
    text: content.text,
    ai,
    aiError,
    aiEnabled: enabled,
  });
});
