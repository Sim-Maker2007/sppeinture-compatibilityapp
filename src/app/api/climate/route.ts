import { NextResponse } from 'next/server';
import { handler } from '@/lib/api';
import { findStations } from '@/lib/db/queries';

/** GET ?q=montreal → stations by name · GET ?lat=45.5&lon=-73.6 → nearest stations. */
export const GET = handler(async (req: Request) => {
  const url = new URL(req.url);
  const lat = Number(url.searchParams.get('lat'));
  const lon = Number(url.searchParams.get('lon'));
  const near = url.searchParams.has('lat') && Number.isFinite(lat) && Number.isFinite(lon);
  return NextResponse.json(await findStations(near ? { lat, lon, limit: 5 } : { q: (url.searchParams.get('q') ?? '').slice(0, 60) }));
});
