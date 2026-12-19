import { NextResponse } from 'next/server';
import { z } from 'zod';
import { aiConfig } from '@/lib/ai/openrouter';
import { extractProduct } from '@/lib/ai/tasks';
import { handler, jsonError, readJson } from '@/lib/api';
import { isPdf, MAX_UPLOAD_BYTES, pdfToText, saveUpload } from '@/lib/files';

/** Reject obvious internal addresses so the URL import can't be used to probe the local network. */
function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) return true;
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

async function download(url: string): Promise<Uint8Array> {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol) || isPrivateHost(u.hostname)) throw new Error('Only public http(s) links are allowed.');
  const res = await fetch(u, { signal: AbortSignal.timeout(30_000), redirect: 'follow' });
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}).`);
  if (Number(res.headers.get('content-length') ?? 0) > MAX_UPLOAD_BYTES) throw new Error('File is larger than 25 MB.');
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_UPLOAD_BYTES) throw new Error('File is larger than 25 MB.');
  return bytes;
}

/**
 * Upload a datasheet PDF (multipart "file") or import one by URL (JSON {url}).
 * Returns the extracted text and, when AI is configured, a product draft for review.
 * Nothing is added to the catalogue until the user saves the product form.
 */
export const POST = handler(async (req: Request) => {
  let bytes: Uint8Array;
  let sourceUrl: string | null = null;

  if ((req.headers.get('content-type') ?? '').includes('multipart/form-data')) {
    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof File)) return jsonError('No file uploaded.');
    if (file.size > MAX_UPLOAD_BYTES) return jsonError('File is larger than 25 MB.');
    bytes = new Uint8Array(await file.arrayBuffer());
  } else {
    const body = await readJson(req);
    sourceUrl = z.url().parse(body.url);
    try {
      bytes = await download(sourceUrl);
    } catch (e) {
      return jsonError(e instanceof Error ? e.message : 'Download failed.', 400);
    }
  }

  if (!isPdf(bytes)) return jsonError('That file is not a PDF.');

  let text: string;
  let pages: number;
  try {
    ({ text, pages } = await pdfToText(bytes));
  } catch {
    return jsonError('Could not read this PDF (it may be encrypted or damaged).');
  }
  const hasText = text.replace(/--- Page \d+ ---/g, '').trim().length >= 80;
  const file = await saveUpload(bytes);

  const { enabled } = aiConfig();
  let ai: Awaited<ReturnType<typeof extractProduct>> | null = null;
  let aiError: string | null = null;
  if (!hasText) {
    aiError = 'This PDF has no text layer (probably a scan). Fill in the form by hand, or find the text version of the datasheet.';
  } else if (enabled) {
    try {
      ai = await extractProduct(text);
    } catch (e) {
      aiError = e instanceof Error ? e.message : 'AI extraction failed.';
    }
  }

  return NextResponse.json({ file, sourceUrl, pages, text: hasText ? text : '', ai, aiError, aiEnabled: enabled });
});
