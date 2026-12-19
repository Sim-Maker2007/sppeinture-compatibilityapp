import { ProductForm } from '@/components/products/ProductForm';
import { EMPTY_PRODUCT_INPUT } from '@/lib/domain/product-schema';

export default function NewProductPage() {
  return <ProductForm initial={EMPTY_PRODUCT_INPUT} />;
}
