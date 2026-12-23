"use client";
import * as React from "react";
import { useSession } from "@/lib/auth-client";
import { toast } from "sonner";
import { getProductForCart, syncLocalCart } from "@/app/actions/cart";
import type { CartItemData } from "@/app/actions/cart";

export interface CartContextValue {
  items: CartItemData[];
  itemCount: number;
  subtotal: number;
  isLoading: boolean;
  error: string | null;
  addItem: (productId: string, quantity?: number, variantId?: string) => Promise<boolean>;
  updateItem: (id: string, quantity: number) => Promise<void>;
  removeItem: (id: string) => Promise<void>;
  clearCart: () => Promise<void>;
  refetch: () => Promise<void>;
}
const CartContext = React.createContext<CartContextValue | null>(null);
export function useCart() {
  const ctx = React.useContext(CartContext);
  if (!ctx) throw new Error("CartProvider required");
  return ctx;
}
export function CartProvider({ children }: { children: React.ReactNode }) {
  const { data: session, isPending } = useSession();
  const userId = session?.user.id;
  const [items, setItems] = React.useState<CartItemData[]>([]),
    [isLoading, setLoading] = React.useState(true),
    [error, setError] = React.useState<string | null>(null);
  const current = React.useRef<CartItemData[]>([]),
    queue = React.useRef<Promise<unknown>>(Promise.resolve()),
    generation = React.useRef(0);
  const commit = React.useCallback((next: CartItemData[]) => {
    current.current = next;
    setItems(next);
  }, []);
  const serialize = React.useCallback(<T,>(work: () => Promise<T>): Promise<T> => {
    const next = queue.current.then(work, work);
    queue.current = next.catch(() => undefined);
    return next;
  }, []);
  const guestItems = () => {
    const value = JSON.parse(localStorage.getItem("guest_cart") ?? "[]") as unknown;
    if (!Array.isArray(value)) throw new Error("Guest cart is invalid.");
    return value as CartItemData[];
  };
  const storeGuest = (next: CartItemData[]) => {
    localStorage.setItem("guest_cart", JSON.stringify(next));
    localStorage.removeItem("guest_cart_merge_id");
    commit(next);
  };
  const refresh = React.useCallback(async () => {
    if (isPending) return;
    const expected = generation.current;
    setLoading(true);
    try {
      if (!userId) {
        const guest = guestItems();
        const refreshed = await Promise.all(
          guest.map(async (item) => {
            const legacy = item.product.images.some((image) =>
              image.imageUrl.startsWith("https://res.cloudinary.com/")
            );
            if (!legacy) return item;
            try {
              const result = await getProductForCart(item.productId);
              if (result.product)
                return { ...item, product: { ...item.product, images: result.product.images } };
            } catch {
              /* Retry on the next refresh. */
            }
            return item;
          })
        );
        if (generation.current !== expected) return;
        if (guest.some((item, index) => item !== refreshed[index]))
          localStorage.setItem("guest_cart", JSON.stringify(refreshed));
        commit(refreshed);
        setError(null);
        return;
      }
      const guest = guestItems();
      if (guest.length) {
        let mergeId = localStorage.getItem("guest_cart_merge_id");
        if (!mergeId) {
          mergeId = crypto.randomUUID();
          localStorage.setItem("guest_cart_merge_id", mergeId);
        }
        const result = await syncLocalCart(
          guest.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            variantId: i.variantId,
          })),
          mergeId
        );
        if (result.error) throw new Error(result.error);
        localStorage.removeItem("guest_cart");
        localStorage.removeItem("guest_cart_merge_id");
      }
      const response = await fetch("/api/cart", { cache: "no-store" });
      if (!response.ok) throw new Error("Could not load cart. Please retry.");
      const data = await response.json();
      if (generation.current === expected) {
        commit(data.cart?.items ?? []);
        setError(null);
      }
    } catch (e) {
      if (generation.current === expected)
        setError(e instanceof Error ? e.message : "Could not load cart.");
    } finally {
      if (generation.current === expected) setLoading(false);
    }
  }, [userId, isPending, commit]);
  const refetch = React.useCallback(() => serialize(refresh), [serialize, refresh]);
  React.useEffect(() => {
    const epoch = ++generation.current;
    void serialize(async () => {
      if (generation.current === epoch) {
        commit([]);
        await refresh();
      }
    });
    return () => {
      generation.current = epoch + 1;
    };
  }, [serialize, refresh, commit]);
  const request = async (url: string, method: string, body?: unknown) => {
    const response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      const result = await response.json();
      throw new Error(result.error ?? "Cart update failed.");
    }
  };
  const addItem = (productId: string, quantity = 1, variantId?: string) =>
    serialize(async () => {
      if (isPending) return false;
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
        toast.error("Quantity must be 1–10.");
        return false;
      }
      try {
        if (userId) {
          await request("/api/cart", "POST", { productId, quantity, variantId });
          await refresh();
        } else {
          const next = [...current.current];
          const index = next.findIndex(
            (i) => i.productId === productId && (i.variantId ?? null) === (variantId ?? null)
          );
          if (index >= 0)
            next[index] = {
              ...next[index],
              quantity: Math.min(10, next[index].quantity + quantity),
            };
          else {
            if (next.length >= 100) throw new Error("Cart can contain up to 100 items.");
            const result = await getProductForCart(productId);
            if (!result.product) throw new Error(result.error);
            const product = result.product,
              variant = variantId
                ? product.variants.find((v) => v.id === variantId && v.isAvailable)
                : null;
            if (variantId && !variant) throw new Error("Variant unavailable.");
            next.push({
              id: crypto.randomUUID(),
              productId,
              variantId: variantId ?? null,
              quantity,
              price: product.price + (variant?.additionalPrice ?? 0),
              product,
              size: variant?.variantName ?? "Standard",
              stems: variant?.stemsQuantity ?? null,
            });
          }
          storeGuest(next);
        }
        setError(null);
        toast.success("Added to cart!");
        return true;
      } catch (e) {
        const message = e instanceof Error ? e.message : "Could not update cart.";
        setError(message);
        toast.error(message);
        return false;
      }
    });
  const mutate = (operation: () => Promise<void>) =>
    serialize(async () => {
      try {
        if (isPending) return;
        await operation();
        setError(null);
      } catch (e) {
        const message = e instanceof Error ? e.message : "Could not update cart.";
        setError(message);
        toast.error(message);
      }
    });
  const updateItem = (id: string, quantity: number) =>
    mutate(async () => {
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10)
        throw new Error("Quantity must be 1–10.");
      if (userId) {
        await request(`/api/cart/items/${id}`, "PATCH", { quantity });
        await refresh();
      } else storeGuest(current.current.map((i) => (i.id === id ? { ...i, quantity } : i)));
    });
  const removeItem = (id: string) =>
    mutate(async () => {
      if (userId) {
        await request(`/api/cart/items/${id}`, "DELETE");
        await refresh();
      } else storeGuest(current.current.filter((i) => i.id !== id));
    });
  const clearCart = () =>
    mutate(async () => {
      if (userId) {
        await request("/api/cart/clear", "DELETE");
        await refresh();
      } else storeGuest([]);
    });
  const value: CartContextValue = {
    items,
    isLoading,
    error,
    itemCount: items.reduce((n, i) => n + i.quantity, 0),
    subtotal: items.reduce((n, i) => n + i.price * i.quantity, 0),
    addItem,
    updateItem,
    removeItem,
    clearCart,
    refetch,
  };
  return (
    <CartContext.Provider value={value}>
      {children}
      {error && (
        <div
          role="alert"
          className="fixed bottom-4 left-4 z-50 max-w-sm rounded-xl border bg-white p-4 text-neutral-900 shadow-lg"
        >
          <p>{error}</p>
          <button className="underline" onClick={() => void refetch()}>
            Retry cart
          </button>
        </div>
      )}
    </CartContext.Provider>
  );
}
