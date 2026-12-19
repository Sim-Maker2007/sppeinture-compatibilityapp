import { connection } from 'next/server';
import { ProductsTable } from '@/components/products/ProductsTable';
import { listProducts } from '@/lib/db/queries';

export default async function ProductsPage() {
  await connection();
  return <ProductsTable products={await listProducts()} />;
}
