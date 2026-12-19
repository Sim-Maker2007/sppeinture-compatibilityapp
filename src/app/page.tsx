import { connection } from 'next/server';
import { Advisor } from '@/components/advisor/Advisor';
import { aiConfig } from '@/lib/ai/openrouter';
import { countReferenceData } from '@/lib/db/queries';

export default async function AdvisorPage() {
  await connection();
  return <Advisor aiEnabled={aiConfig().enabled} referenceData={await countReferenceData()} />;
}
