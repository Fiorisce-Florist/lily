"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ShopHero } from "./sections/shop-hero";
import { ShopToolbar } from "./sections/shop-toolbar";
import { ShopSidebar } from "./sections/shop-sidebar";
import { ShopGrid } from "./sections/shop-grid";
import type { Bouquet } from "./data/bouquets";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationPrevious,
  PaginationNext,
} from "@/components/ui/pagination";

export type SortKey = "featured" | "price-asc" | "price-desc" | "newest" | "bestseller";

export interface FilterState {
  categories: string[];
  occasions: string[];
  colors: string[];
  flowers: string[];
  sizes: string[];
  priceRange: [number, number];
  availability: "all" | "in-stock";
}

export interface FilterOptions {
  categories: string[];
  occasions: string[];
  colors: string[];
  flowers: string[];
  sizes: string[];
  maxPrice: number;
}

const DEFAULT_FILTERS: FilterState = {
  categories: [],
  occasions: [],
  colors: [],
  flowers: [],
  sizes: [],
  priceRange: [0, 2000000],
  availability: "all",
};

export default function ShopModule({
  bouquets = [],
  initialOccasion,
  initialCategory,
  availableCategories = [],
  availableTags = [],
  filterStats,
  resultCount,
  pageSize,
}: {
  bouquets: Bouquet[];
  initialOccasion?: string;
  initialCategory?: string;
  availableCategories?: { id: string; name: string; slug: string }[];
  availableTags?: { id: string; name: string; slug: string; type: string }[];
  filterStats: { maxPrice: number; sizes: string[] };
  resultCount: number;
  pageSize: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const options = React.useMemo<FilterOptions>(() => {
    return {
      categories: availableCategories.map((c) => c.name).sort(),
      occasions: availableTags
        .filter((t) => t.type === "OCCASION")
        .map((t) => t.name)
        .sort(),
      colors: availableTags
        .filter((t) => t.type === "COLOR")
        .map((t) => t.name)
        .sort(),
      flowers: availableTags
        .filter((tag) => tag.type === "FLOWER")
        .map((tag) => tag.name)
        .sort(),
      sizes: [...filterStats.sizes].sort((a, b) => {
        const order = ["s", "m", "l", "xl"];
        const indexA = order.indexOf(a.toLowerCase());
        const indexB = order.indexOf(b.toLowerCase());
        if (indexA !== -1 && indexB !== -1) return indexA - indexB;
        if (indexA !== -1) return -1;
        if (indexB !== -1) return 1;
        return a.localeCompare(b);
      }),
      maxPrice: filterStats.maxPrice,
    };
  }, [availableCategories, availableTags, filterStats]);

  const [query, setQuery] = React.useState(() => searchParams.get("q") ?? "");
  const [sort, setSort] = React.useState<SortKey>(() => {
    const value = searchParams.get("sort") as SortKey | null;
    return value && ["featured", "price-asc", "price-desc", "newest", "bestseller"].includes(value)
      ? value
      : "featured";
  });
  const [currentPage, setCurrentPage] = React.useState(() => {
    const value = Number(searchParams.get("page"));
    return Number.isInteger(value) && value > 0 ? value : 1;
  });
  const [filters, setFilters] = React.useState<FilterState>(() => {
    const initFilters = { ...DEFAULT_FILTERS };

    const list = (key: string) =>
      (searchParams.get(key) ?? "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
    const matchNames = (values: string[], candidates: string[]) =>
      values
        .map((value) =>
          candidates.find((candidate) => candidate.toLowerCase() === value.toLowerCase())
        )
        .filter((value): value is string => Boolean(value));

    if (initialOccasion) {
      const occasionStr = initialOccasion.toLowerCase();
      const matched = options.occasions.find((o) => o.toLowerCase() === occasionStr);
      if (matched) {
        initFilters.occasions = [matched];
      }
    }

    if (initialCategory) {
      const catStr = initialCategory.toLowerCase();
      // Match by slug or name
      const matchedCat = bouquets.find(
        (b) => b.categorySlug?.toLowerCase() === catStr || b.category?.toLowerCase() === catStr
      )?.category;
      if (matchedCat) {
        initFilters.categories = [matchedCat];
      }
    }

    const categoryValues = list("category");
    if (categoryValues.length > 0) {
      initFilters.categories = categoryValues
        .map(
          (value) =>
            availableCategories.find(
              (category) =>
                category.slug.toLowerCase() === value.toLowerCase() ||
                category.name.toLowerCase() === value.toLowerCase()
            )?.name
        )
        .filter((value): value is string => Boolean(value));
    }
    const occasionValues = list("occasion");
    if (occasionValues.length)
      initFilters.occasions = matchNames(occasionValues, options.occasions);
    const colorValues = list("color");
    if (colorValues.length) initFilters.colors = matchNames(colorValues, options.colors);
    const flowerValues = list("flower");
    if (flowerValues.length) initFilters.flowers = matchNames(flowerValues, options.flowers);
    const sizeValues = list("size");
    if (sizeValues.length) initFilters.sizes = matchNames(sizeValues, options.sizes);
    const minPrice = Number(searchParams.get("minPrice"));
    const maxPrice = Number(searchParams.get("maxPrice"));
    initFilters.priceRange = [
      Number.isFinite(minPrice) && minPrice >= 0 ? minPrice : 0,
      Number.isFinite(maxPrice) && maxPrice >= 0 ? maxPrice : Math.max(options.maxPrice, 1),
    ];
    initFilters.availability = searchParams.get("stock") === "in" ? "in-stock" : "all";

    return initFilters;
  });

  React.useEffect(() => {
    const timeout = window.setTimeout(() => {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (sort !== "featured") params.set("sort", sort);
      if (currentPage > 1) params.set("page", String(currentPage));
      const categorySlugs = filters.categories.map(
        (name) => availableCategories.find((category) => category.name === name)?.slug ?? name
      );
      if (categorySlugs.length) params.set("category", categorySlugs.join(","));
      if (filters.occasions.length) params.set("occasion", filters.occasions.join(","));
      if (filters.colors.length) params.set("color", filters.colors.join(","));
      if (filters.flowers.length) params.set("flower", filters.flowers.join(","));
      if (filters.sizes.length) params.set("size", filters.sizes.join(","));
      if (filters.availability === "in-stock") params.set("stock", "in");
      if (filters.priceRange[0] > 0) params.set("minPrice", String(filters.priceRange[0]));
      if (filters.priceRange[1] < options.maxPrice) {
        params.set("maxPrice", String(filters.priceRange[1]));
      }
      const nextUrl = params.size ? `${pathname}?${params}` : pathname;
      const currentUrl = searchParams.size ? `${pathname}?${searchParams}` : pathname;
      if (nextUrl !== currentUrl) router.replace(nextUrl, { scroll: false });
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [
    availableCategories,
    currentPage,
    filters,
    options.maxPrice,
    pathname,
    query,
    router,
    searchParams,
    sort,
  ]);

  const handleQueryChange = React.useCallback((q: string) => {
    setQuery(q);
    setCurrentPage(1);
  }, []);
  const handleSortChange = React.useCallback((s: SortKey) => {
    setSort(s);
    setCurrentPage(1);
  }, []);
  const handleFiltersChange = React.useCallback((f: FilterState) => {
    setFilters(f);
    setCurrentPage(1);
  }, []);

  const [viewMode, setViewMode] = React.useState<"grid" | "list">("grid");

  const activeFilterCount =
    filters.occasions.length +
    filters.flowers.length +
    filters.colors.length +
    filters.sizes.length +
    (filters.availability !== "all" ? 1 : 0) +
    (filters.priceRange[0] > 0 || filters.priceRange[1] < options.maxPrice ? 1 : 0);

  const totalPages = Math.ceil(resultCount / pageSize);

  return (
    <div className="min-h-screen bg-cornsilk-100 dark:bg-neutral-950">
      <ShopHero query={query} onQueryChange={handleQueryChange} />

      <div className="container mx-auto px-4 py-10 sm:px-6 lg:px-8">
        <ShopToolbar
          resultCount={resultCount}
          sort={sort}
          onSortChange={handleSortChange}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          activeFilterCount={activeFilterCount}
          filters={filters}
          onFiltersChange={handleFiltersChange}
          options={options}
        />

        <div className="mt-6 flex gap-8">
          {/* Sidebar — desktop only */}
          <aside className="hidden w-64 shrink-0 lg:block">
            <ShopSidebar
              filters={filters}
              onFiltersChange={handleFiltersChange}
              options={options}
            />
          </aside>

          {/* Product grid */}
          <div className="flex-1 min-w-0 flex flex-col gap-8 pb-12">
            <ShopGrid bouquets={bouquets} viewMode={viewMode} />

            {totalPages > 1 && (
              <Pagination>
                <PaginationContent>
                  <PaginationItem>
                    <PaginationPrevious
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className={
                        currentPage === 1 ? "pointer-events-none opacity-50" : "cursor-pointer"
                      }
                    />
                  </PaginationItem>

                  {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
                    <PaginationItem key={page}>
                      <PaginationLink
                        isActive={currentPage === page}
                        onClick={() => setCurrentPage(page)}
                        className="cursor-pointer"
                      >
                        {page}
                      </PaginationLink>
                    </PaginationItem>
                  ))}

                  <PaginationItem>
                    <PaginationNext
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      className={
                        currentPage === totalPages
                          ? "pointer-events-none opacity-50"
                          : "cursor-pointer"
                      }
                    />
                  </PaginationItem>
                </PaginationContent>
              </Pagination>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
