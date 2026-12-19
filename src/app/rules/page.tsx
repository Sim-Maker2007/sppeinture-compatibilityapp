import { connection } from 'next/server';
import { RulesMatrix } from '@/components/rules/RulesMatrix';
import { listRules } from '@/lib/db/queries';

export default async function RulesPage() {
  await connection();
  return <RulesMatrix rules={await listRules()} />;
}
