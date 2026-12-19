import { connection } from 'next/server';
import { ImportWizard } from '@/components/products/ImportWizard';
import { aiConfig } from '@/lib/ai/openrouter';

export default async function ImportPage() {
  await connection();
  return <ImportWizard aiEnabled={aiConfig().enabled} />;
}
