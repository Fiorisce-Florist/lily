import { notFound } from "next/navigation";
import { ProductDetailModule } from "@/modules/ProductDetailModule";
import { getProductBySlug, getProducts, getRelatedProducts } from "@/app/actions/products";
import { mapProductToBouquet } from "@/lib/product-mapper";

export async function generateStaticParams() {
  const { products } = await getProducts();
  return (products || []).map((b) => ({ slug: b.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { product } = await getProductBySlug(slug);
  if (!product) return {};
  return {
    title: `${product.name}`,
    description: product.description,
    alternates: { canonical: `/shop/${product.slug}` },
    openGraph: {
      type: "website",
      title: product.name,
      description: product.description ?? undefined,
      images: product.images[0]?.imageUrl ? [{ url: product.images[0].imageUrl }] : undefined,
    },
  };
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { product } = await getProductBySlug(slug);
  if (!product) notFound();

  const { products: relatedProducts } = await getRelatedProducts(product.id, product.categoryId, 8);
  const relatedBouquets = relatedProducts.map(mapProductToBouquet);
  const bouquet = mapProductToBouquet(product);

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const productJsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.description,
    image: product.images.map((image) => image.imageUrl),
    sku: product.id,
    brand: { "@type": "Brand", name: "Fiorisce" },
    offers: {
      "@type": "Offer",
      url: `${appUrl}/shop/${product.slug}`,
      priceCurrency: "IDR",
      price: Number(product.price),
      availability: product.isAvailable
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock",
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd).replace(/</g, "\\u003c") }}
      />
      <ProductDetailModule bouquet={bouquet} relatedBouquets={relatedBouquets} />
    </>
  );
}
