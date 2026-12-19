import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { extractText, getDocumentProxy } from 'unpdf';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export function uploadDir(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.env.UPLOAD_DIR || './data/uploads');
}

/** Stored file names are always `<uuid>.pdf`, which keeps paths safe. */
export const STORED_NAME = /^[0-9a-f-]{36}\.pdf$/;

export async function saveUpload(bytes: Uint8Array): Promise<string> {
  const name = `${randomUUID()}.pdf`;
  await fs.mkdir(uploadDir(), { recursive: true });
  await fs.writeFile(path.join(/*turbopackIgnore: true*/ uploadDir(), name), bytes);
  return name;
}

export async function readUpload(name: string): Promise<Buffer | null> {
  if (!STORED_NAME.test(name)) return null;
  try {
    return await fs.readFile(path.join(/*turbopackIgnore: true*/ uploadDir(), name));
  } catch {
    return null;
  }
}

export function isPdf(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
}

export async function pdfToText(bytes: Uint8Array): Promise<{ text: string; pages: number }> {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  const pages = text.map((t, i) => `--- Page ${i + 1} ---\n${t.trim()}`).join('\n\n');
  return { text: pages, pages: totalPages };
}

/** Reject obvious internal addresses so link imports can't be used to probe the local network. */
export function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) return true;
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export interface Downloaded {
  bytes: Uint8Array;
  contentType: string;
}

export async function download(url: string): Promise<Downloaded> {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol) || isPrivateHost(u.hostname)) throw new Error('Only public http(s) links are allowed.');
  const res = await fetch(u, {
    signal: AbortSignal.timeout(30_000),
    redirect: 'follow',
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PaintCompatibilityAdvisor/1.0)', Accept: 'application/pdf,text/html;q=0.8,*/*;q=0.5' },
  });
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}).`);
  if (Number(res.headers.get('content-length') ?? 0) > MAX_UPLOAD_BYTES) throw new Error('File is larger than 25 MB.');
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_UPLOAD_BYTES) throw new Error('File is larger than 25 MB.');
  return { bytes, contentType: res.headers.get('content-type') ?? '' };
}

/** Readable text from an HTML datasheet page (some manufacturers publish TDS as web pages). */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|header|footer|nav)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h\d)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/&deg;/g, '°')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

export interface DatasheetContent {
  /** Stored PDF name, null for an HTML page. */
  file: string | null;
  text: string;
  pages: number;
  hasText: boolean;
}

/** Turn downloaded or uploaded bytes into stored datasheet content. */
export async function readDatasheet(bytes: Uint8Array, contentType = ''): Promise<DatasheetContent> {
  if (isPdf(bytes)) {
    let parsed: { text: string; pages: number };
    try {
      parsed = await pdfToText(bytes);
    } catch {
      throw new Error('Could not read this PDF (it may be encrypted or damaged).');
    }
    const hasText = parsed.text.replace(/--- Page \d+ ---/g, '').trim().length >= 80;
    return { file: await saveUpload(bytes), text: hasText ? parsed.text : '', pages: parsed.pages, hasText };
  }
  if (/html|text\/plain/i.test(contentType)) {
    const text = htmlToText(new TextDecoder().decode(bytes)).slice(0, 200_000);
    return { file: null, text, pages: 0, hasText: text.length >= 200 };
  }
  throw new Error('That file is not a PDF.');
}
