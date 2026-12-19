import { connection } from 'next/server';
import { Advisor } from '@/components/advisor/Advisor';
import { aiConfig } from '@/lib/ai/openrouter';

export default async function AdvisorPage() {
  await connection();
  return <Advisor aiEnabled={aiConfig().enabled} />;
}
