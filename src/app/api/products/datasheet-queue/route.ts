import { NextResponse } from 'next/server';
import { handler } from '@/lib/api';
import { listDatasheetQueue } from '@/lib/db/queries';

/** Products that have a datasheet link but no datasheet text stored yet. */
export const GET = handler(async () => NextResponse.json(await listDatasheetQueue()));
