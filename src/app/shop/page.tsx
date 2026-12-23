import ShopModule from "@/modules/ShopModule";
import { Metadata } from "next";
import { getProducts, getCategories, getTags, getCatalogFilterStats } from "@/app/actions/products";
import type { Bouquet } from "@/modules/ShopModule/data/bouquets";
import { mapProductToBouquet } from "@/lib/product-mapper";

export const metadata: Metadata = {
  title: "Shop",
  description:
    "Discover handcrafted bouquets for every occasion. Filter by occasion, color, and price. Fresh daily arrangements delivered.",
};

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const resolvedSearchParams = await searchParams;
  const categorySlug = Array.isArray(resolvedSearchParams.category)
    ? resolvedSearchParams.category[0]
    : resolvedSearchParams.category;
  const occasion = Array.isArray(resolvedSearchParams.occasion)
    ? resolvedSearchParams.occasion[0]
    : resolvedSearchParams.occasion;

  const list = (key: string) => {
    const value = resolvedSearchParams[key];
    return (Array.isArray(value) ? value.join(",") : (value ?? ""))
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  };

  const [{ categories }, { tags }, filterStats] = await Promise.all([
    getCategories(),
    getTags(),
    getCatalogFilterStats(),
  ]);
  const categoryValues = list("category");
  const tagSlugsFor = (key: string, type: string) =>
    list(key)
      .map(
        (value) =>
          tags.find(
            (tag) =>
              tag.type === type &&
              (tag.slug.toLowerCase() === value.toLowerCase() ||
                tag.name.toLowerCase() === value.toLowerCase())
          )?.slug
      )
      .filter((value): value is string => Boolean(value));
  const page = Math.max(1, Number(resolvedSearchParams.page) || 1);
  const minPrice = Number(resolvedSearchParams.minPrice);
  const maxPrice = Number(resolvedSearchParams.maxPrice);
  const sort = resolvedSearchParams.sort;
  const sortBy =
    typeof sort === "string" &&
    ["featured", "price-asc", "price-desc", "newest", "bestseller"].includes(sort)
      ? (sort as "featured" | "price-asc" | "price-desc" | "newest" | "bestseller")
      : "featured";

  const { products, total } = await getProducts({
    categorySlugs: categoryValues,
    tagGroups: [
      tagSlugsFor("occasion", "OCCASION"),
      tagSlugsFor("color", "COLOR"),
      tagSlugsFor("flower", "FLOWER"),
    ],
    variantNames: list("size"),
    search: typeof resolvedSearchParams.q === "string" ? resolvedSearchParams.q : undefined,
    sortBy,
    inStockOnly: resolvedSearchParams.stock === "in",
    minPrice: Number.isFinite(minPrice) && minPrice >= 0 ? minPrice : undefined,
    maxPrice: Number.isFinite(maxPrice) && maxPrice >= 0 ? maxPrice : undefined,
    page,
    pageSize: 24,
  });

  const bouquets: Bouquet[] = (products || []).map(mapProductToBouquet);

  return (
    <ShopModule
      key={JSON.stringify(resolvedSearchParams)}
      bouquets={bouquets}
      initialOccasion={occasion}
      initialCategory={categorySlug}
      availableCategories={categories || []}
      availableTags={tags || []}
      filterStats={filterStats}
      resultCount={total}
      pageSize={24}
    />
  );
}
