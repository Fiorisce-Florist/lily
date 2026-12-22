"use client";
import { useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { resumeCheckout } from "@/app/actions/orders";
const KEY = "fiorisce_checkout_attempt";
export function useCheckoutAttempt() {
  const router = useRouter();
  const ref = useRef<string | null>(null);
  useEffect(() => {
    let active = true;
    const value = sessionStorage.getItem(KEY);
    if (value && /^[0-9a-f-]{36}$/.test(value)) {
      ref.current = value;
      void resumeCheckout(value)
        .then((order) => {
          if (!active) return;
          if (order) {
            sessionStorage.removeItem(KEY);
            router.replace(`/orders/${order}`);
          } else {
            ref.current = null;
            sessionStorage.removeItem(KEY);
          }
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
    };
  }, [router]);
  return {
    get() {
      return ref.current;
    },
    set(value: string) {
      ref.current = value;
      sessionStorage.setItem(KEY, value);
    },
    persist() {
      if (ref.current) sessionStorage.setItem(KEY, ref.current);
    },
    clear() {
      ref.current = null;
      sessionStorage.removeItem(KEY);
    },
  };
}
