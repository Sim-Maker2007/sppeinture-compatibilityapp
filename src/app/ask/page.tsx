import { connection } from 'next/server';
import { AskPanel } from '@/components/AskPanel';
import { aiConfig } from '@/lib/ai/openrouter';
import { countPassages } from '@/lib/db/queries';

export default async function AskPage() {
  await connection();
  return <AskPanel aiEnabled={aiConfig().enabled} passageCount={await countPassages()} />;
}
