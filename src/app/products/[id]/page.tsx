import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { ProductForm } from '@/components/products/ProductForm';
import { getProduct, getProductsByIds, listSpaceTypes } from '@/lib/db/queries';
import { productToInput } from '@/lib/domain/product-schema';

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const product = await getProduct((await params).id);
  if (!product) notFound();
  const primers = await getProductsByIds([...new Set(product.systems.map((s) => s.primerId).filter((x): x is string => !!x))]);
  const names = new Map(primers.map((p) => [p.id, `${p.brand} ${p.name}`]));
  const spaces = new Map((await listSpaceTypes()).map((s) => [s.id, s.nameEn]));
  return (
    <ProductForm
      id={product.id}
      initial={productToInput(product)}
      isSample={product.isSample}
      datasheetFile={product.datasheetFile}
      datasheetText={product.datasheetText}
      systems={product.systems.map((s) => ({ ...s, primerName: s.primerId ? (names.get(s.primerId) ?? null) : null }))}
      tier={product.tier}
      testResults={product.testResults}
      ratingEvidence={product.ratingEvidence}
      siteLimits={product.siteLimits}
      odour={product.odour}
      certifications={product.certifications}
      spaceLimits={Object.entries(product.spaceLimits).map(([id, v]) => ({ space: spaces.get(id) ?? id, ...v }))}
    />
  );
}
