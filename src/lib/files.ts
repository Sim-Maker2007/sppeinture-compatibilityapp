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
