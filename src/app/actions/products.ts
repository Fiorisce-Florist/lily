"use server";

import { prisma } from "@/lib/prisma";
import { Prisma, TagType } from "@prisma/client";

export interface GetProductsParams {
  categorySlug?: string;
  categorySlugs?: string[];
  tagSlugs?: string[];
  tagGroups?: string[][];
  search?: string;
  sortBy?: "featured" | "price-asc" | "price-desc" | "newest" | "bestseller";
  inStockOnly?: boolean;
  variantNames?: string[];
  minPrice?: number;
  maxPrice?: number;
  page?: number;
  pageSize?: number;
}

import { z } from "zod";
import { unstable_cache } from "next/cache";

const getProductsCached = unstable_cache(
  async (params?: GetProductsParams) => {
    const where: Prisma.ProductWhereInput = {
      status: "ACTIVE",
    };

    if (params?.inStockOnly) {
      where.isAvailable = true;
    }

    if (params?.categorySlug) {
      where.category = {
        slug: params.categorySlug,
      };
    }

    if (params?.categorySlugs?.length) {
      where.category = { slug: { in: params.categorySlugs } };
    }

    const andFilters: Prisma.ProductWhereInput[] = [];
    if (params?.tagSlugs && params.tagSlugs.length > 0) {
      andFilters.push(
        ...params.tagSlugs.map((slug) => ({
          tags: {
            some: {
              tag: { slug },
            },
          },
        }))
      );
    }
    if (params?.tagGroups?.length) {
      andFilters.push(
        ...params.tagGroups
          .filter((group) => group.length > 0)
          .map((group) => ({ tags: { some: { tag: { slug: { in: group } } } } }))
      );
    }
    if (params?.variantNames?.length) {
      andFilters.push({ variants: { some: { variantName: { in: params.variantNames } } } });
    }
    if (andFilters.length) where.AND = andFilters;

    if (params?.search) {
      where.OR = [
        { name: { contains: params.search, mode: "insensitive" } },
        { description: { contains: params.search, mode: "insensitive" } },
      ];
    }

    if (params?.minPrice !== undefined || params?.maxPrice !== undefined) {
      where.price = {
        gte: params.minPrice,
        lte: params.maxPrice,
      };
    }

    let orderBy: Prisma.ProductOrderByWithRelationInput = {
      createdAt: "desc", // Default to newest
    };

    if (params?.sortBy === "price-asc") {
      orderBy = { price: "asc" };
    } else if (params?.sortBy === "price-desc") {
      orderBy = { price: "desc" };
    } else if (params?.sortBy === "bestseller") {
      orderBy = { orderItems: { _count: "desc" } };
    }

    const pageSize = params?.pageSize ? Math.max(1, Math.min(48, Math.floor(params.pageSize))) : 24;
    const page = Math.max(1, Math.floor(params?.page ?? 1));
    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        orderBy,
        skip: pageSize ? (page - 1) * pageSize : undefined,
        take: pageSize,
        include: {
          category: {
            select: { name: true, slug: true },
          },
          images: {
            where: { isPrimary: true },
            take: 1,
          },
          variants: true,
          tags: {
            include: {
              tag: { select: { name: true, slug: true, type: true } },
            },
          },
        },
      }),
      prisma.product.count({ where }),
    ]);

    return { products, total, error: null };
  },
  ["products-list"],
  { tags: ["products"], revalidate: 300 }
);

export async function getProducts(params?: GetProductsParams) {
  try {
    params = catalogParamsSchema.parse(params ?? {});
    return await getProductsCached(params);
  } catch {
    return { products: [], total: 0, error: "Failed to fetch products." };
  }
}

const getProductBySlugCached = unstable_cache(
  async (slug: string) => {
    const product = await prisma.product.findUnique({
      where: { slug, status: "ACTIVE" },
      include: {
        category: true,
        images: {
          orderBy: { isPrimary: "desc" },
        },
        variants: true,
        tags: {
          include: {
            tag: true,
          },
        },
      },
    });

    if (!product) {
      return { product: null, error: "Product not found." };
    }

    return { product, error: null };
  },
  ["product-by-slug"],
  { tags: ["products"], revalidate: 300 }
);

export async function getProductBySlug(slug: string) {
  try {
    return await getProductBySlugCached(slug);
  } catch {
    return { product: null, error: "Failed to fetch product details." };
  }
}

export async function getRelatedProducts(productId: string, categoryId: string, limit = 8) {
  try {
    const products = await prisma.product.findMany({
      where: {
        id: { not: productId },
        categoryId,
        status: "ACTIVE",
        isAvailable: true,
      },
      orderBy: { createdAt: "desc" },
      take: Math.max(1, Math.min(12, limit)),
      include: {
        category: { select: { name: true, slug: true } },
        images: { where: { isPrimary: true }, take: 1 },
        variants: true,
        tags: { include: { tag: { select: { name: true, slug: true, type: true } } } },
      },
    });
    return { products, error: null };
  } catch (error) {
    console.error("Error fetching related products:", error);
    return { products: [], error: "Failed to fetch related products." };
  }
}

const getCategoriesCached = unstable_cache(
  async () => {
    const categories = await prisma.category.findMany({
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: { products: { where: { status: "ACTIVE" } } },
        },
      },
    });
    return { categories, error: null };
  },
  ["categories-list"],
  { tags: ["categories"], revalidate: 300 }
);

export async function getCategories() {
  try {
    return await getCategoriesCached();
  } catch {
    return { categories: [], error: "Failed to fetch categories." };
  }
}

const getTagsCached = unstable_cache(
  async (type?: TagType) => {
    const tags = await prisma.tag.findMany({
      where: type ? { type } : undefined,
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: { products: true },
        },
      },
    });
    return { tags, error: null };
  },
  ["tags-list"],
  { tags: ["tags"], revalidate: 300 }
);

export async function getTags(type?: TagType) {
  try {
    return await getTagsCached(type);
  } catch {
    return { tags: [], error: "Failed to fetch tags." };
  }
}

export async function getCatalogFilterStats() {
  const [price, variants] = await Promise.all([
    prisma.product.aggregate({
      where: { status: "ACTIVE" },
      _max: { price: true },
    }),
    prisma.productVariant.findMany({
      where: { product: { status: "ACTIVE" } },
      distinct: ["variantName"],
      select: { variantName: true },
      orderBy: { variantName: "asc" },
    }),
  ]);

  return {
    maxPrice: Number(price._max.price ?? 0),
    sizes: variants.map((variant) => variant.variantName),
  };
}

const strings = z.array(z.string().max(100)).max(100);
const catalogParamsSchema = z.object({
  categorySlug: z.string().max(100).optional(),
  categorySlugs: strings.optional(),
  tagSlugs: strings.optional(),
  tagGroups: z.array(strings).max(10).optional(),
  search: z.string().max(200).optional(),
  sortBy: z.enum(["featured", "price-asc", "price-desc", "newest", "bestseller"]).optional(),
  inStockOnly: z.boolean().optional(),
  variantNames: strings.optional(),
  minPrice: z.number().finite().nonnegative().optional(),
  maxPrice: z.number().finite().nonnegative().optional(),
  page: z.number().int().min(1).max(100000).optional(),
  pageSize: z.number().int().min(1).max(50).optional(),
});
