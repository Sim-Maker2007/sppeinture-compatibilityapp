import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { ProductForm } from '@/components/products/ProductForm';
import { getProduct } from '@/lib/db/queries';
import { productToInput } from '@/lib/domain/product-schema';

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const product = await getProduct((await params).id);
  if (!product) notFound();
  return (
    <ProductForm
      id={product.id}
      initial={productToInput(product)}
      isSample={product.isSample}
      datasheetFile={product.datasheetFile}
      datasheetText={product.datasheetText}
    />
  );
}
