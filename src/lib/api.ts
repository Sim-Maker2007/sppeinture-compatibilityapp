import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { AiError } from './ai/openrouter';

export function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

/** Wrap a route handler: turn known errors into clean JSON responses. */
export function handler<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (err) {
      if (err instanceof ZodError) {
        const first = err.issues[0];
        return jsonError(`Invalid input${first ? ` (${first.path.join('.')}: ${first.message})` : ''}`, 400);
      }
      if (err instanceof AiError) return jsonError(err.message, err.status);
      console.error(err);
      return jsonError('Unexpected server error. Check the server logs.', 500);
    }
  };
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function parseLang(v: unknown): 'en' | 'fr' {
  return v === 'fr' ? 'fr' : 'en';
}
