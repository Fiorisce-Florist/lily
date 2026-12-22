"use client";

import * as React from "react";
import Link from "next/link";

import { useRouter, useSearchParams } from "next/navigation";
import {
  CreditCard,
  ChevronLeft,
  Loader2,
  MapPin,
  Calendar as CalendarIcon,
  Clock,
  AlertTriangle,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";

import { Button } from "@/components/ui/button";

import { Label } from "@/components/ui/label";

import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { useCart } from "@/context/cart-context";
import { useSession } from "@/lib/auth-client";
import { useCheckoutAttempt } from "./hooks/use-checkout-attempt";
import { createOrder } from "@/app/actions/orders";
import type { CreateOrderFormData } from "@/app/actions/orders";
import type { ProfileData, AddressData } from "@/app/actions/profile";
import { formatPrice } from "@/lib/formatters";
import { useLanguage } from "@/config/use-language";
import { trackEvent } from "@/lib/analytics";
import { calculatePaperBags, getPackagingSize } from "@/lib/paper-bag";
import { pickupTimeError } from "@/lib/pickup-time";
import { getJakartaDateKey } from "@/lib/pickup-availability";
import { isDateKeyInPickupWindow } from "@/lib/pickup-availability";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getPickupValidationMessage(
  date: string,
  time: string | undefined,
  openPickupDates: Set<string>,
  messages: {
    pickupDateRequired: string;
    pickupTimeRequired: string;
    pickupTimeInvalid: string;
    pickupPast: string;
    pickupHours: string;
    pickupMinimum: string;
  }
) {
  if (!date) return messages.pickupDateRequired;
  if (!openPickupDates.has(date)) {
    return "Selected pickup/delivery date is not available. Please choose another date.";
  }
  if (!time) return messages.pickupTimeRequired;

  const code = pickupTimeError(date, time);
  return code
    ? {
        date: messages.pickupDateRequired,
        time: messages.pickupTimeInvalid,
        past: messages.pickupPast,
        hours: messages.pickupHours,
        minimum: messages.pickupMinimum,
      }[code]
    : null;
}

// ─── Order Summary Panel ──────────────────────────────────────────────────────

import { Field, SavedAddressPicker } from "./components/address-fields";
import { OrderSummaryPanel } from "./components/order-summary";

interface CheckoutModuleProps {
  profile: ProfileData | null;
  addresses: AddressData[];
  openPickupDates: string[];
}

export function CheckoutModule({ profile, addresses, openPickupDates }: CheckoutModuleProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: session, isPending } = useSession();
  const { dictionary } = useLanguage();
  const status = isPending ? "loading" : session ? "authenticated" : "unauthenticated";
  const openPickupDateSet = React.useMemo(() => new Set(openPickupDates), [openPickupDates]);

  const { items: allItems, isLoading: cartLoading, refetch } = useCart();

  // Filter items based on URL query parameter `?items=id1,id2`
  const selectedItemIdsParam = searchParams.get("items");
  const checkoutPath = React.useMemo(() => {
    const query = searchParams.toString();
    return query ? `/checkout?${query}` : "/checkout";
  }, [searchParams]);
  const selectedItemIds = React.useMemo(() => {
    return selectedItemIdsParam ? selectedItemIdsParam.split(",") : [];
  }, [selectedItemIdsParam]);

  const items = React.useMemo(() => {
    if (selectedItemIds.length === 0) return allItems;
    return allItems.filter((item) => selectedItemIds.includes(item.id));
  }, [allItems, selectedItemIds]);

  // Recalculate subtotal for selected items
  const subtotal = React.useMemo(() => {
    return items.reduce((acc, item) => acc + item.price * item.quantity, 0);
  }, [items]);
  const itemCount = React.useMemo(() => {
    return items.reduce((acc, item) => acc + item.quantity, 0);
  }, [items]);
  const categoryMix = React.useMemo(() => {
    return [...new Set(items.map((item) => item.product.category?.slug).filter(Boolean))];
  }, [items]);

  const [isProcessing, setIsProcessing] = React.useState(false);
  const [isTermsModalOpen, setIsTermsModalOpen] = React.useState(false);
  const [isTermsAccepted, setIsTermsAccepted] = React.useState(false);
  const checkoutAttemptId = useCheckoutAttempt();
  const checkoutStartedTracked = React.useRef(false);
  const t = dictionary.termsAndConditions;

  React.useEffect(() => {
    if (status === "unauthenticated") {
      toast.error("Please log in to checkout.");
    }
  }, [status]);

  // ── Derive initial contact from profile ──────────────────────────────────
  const nameParts = (profile?.name ?? session?.user?.name ?? "").split(" ");
  const initialFirst = nameParts[0] ?? "";
  const initialLast = nameParts.slice(1).join(" ");
  const initialEmail = profile?.email ?? session?.user?.email ?? "";
  const initialPhone = profile?.phone ?? "";

  // ── Form state ─────────────────────────────────────────────────────────
  const [form, setForm] = React.useState<CreateOrderFormData>({
    checkoutAttemptId: "",
    firstName: initialFirst,
    lastName: initialLast,
    email: initialEmail,
    phone: initialPhone,
    address: "",
    apartment: "",
    city: "",
    postalCode: "",
    deliveryMethod: "PICKUP",
    deliveryDate: "",
    deliveryTime: "",
    messageCard: "",
    includePaperBag: false,
  });

  React.useEffect(() => {
    if (
      checkoutStartedTracked.current ||
      status !== "authenticated" ||
      cartLoading ||
      items.length === 0
    ) {
      return;
    }

    checkoutStartedTracked.current = true;
    trackEvent("checkout_started", {
      source: selectedItemIds.length > 0 ? "cart_selected_items" : "cart_all_items",
      selected_item_count: items.length,
      item_count: itemCount,
      cart_subtotal: subtotal,
      category_mix: categoryMix,
      delivery_method: form.deliveryMethod,
    });
  }, [
    cartLoading,
    categoryMix,
    form.deliveryMethod,
    itemCount,
    items.length,
    selectedItemIds.length,
    status,
    subtotal,
  ]);

  // Track which saved address is selected (null = enter new)
  // Start with null; if there are saved addresses, the user chooses.
  const [selectedAddressId, setSelectedAddressId] = React.useState<string | null>(
    addresses.length > 0 ? addresses[0].id : null
  );

  // Pre-fill address form when a saved address is picked
  React.useEffect(() => {
    if (selectedAddressId === null) {
      // User chose "new address" — clear address fields only
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setForm((prev) => ({
        ...prev,
        phone: prev.phone || initialPhone,
        address: "",
        apartment: "",
        city: "",
        postalCode: "",
      }));
      return;
    }
    const addr = addresses.find((a) => a.id === selectedAddressId);
    if (!addr) return;
    setForm((prev) => ({
      ...prev,
      phone: prev.phone || addr.phone,
      address: addr.address,
      apartment: "",
      city: addr.city,
      postalCode: addr.postalCode,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAddressId]);

  // Pre-fill first saved address on mount (only once)
  React.useEffect(() => {
    if (addresses.length > 0) {
      const addr = addresses[0];
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setForm((prev) => ({
        ...prev,
        phone: prev.phone || addr.phone,
        address: addr.address,
        city: addr.city,
        postalCode: addr.postalCode,
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isPapanBungaOnly =
    items.length > 0 && items.every((i) => i.product.category?.slug === "papan-bunga");

  const hasItemAboveL = React.useMemo(() => {
    return items.some((item) => {
      const variantName = item.size || item.product.variants?.[0]?.variantName;
      return getPackagingSize(variantName) === "oversized";
    });
  }, [items]);

  const checkoutTotal = React.useMemo(() => {
    const bagTotal = calculatePaperBags(
      items.map((item) => ({
        productName: item.product.name,
        variantName: item.size || item.product.variants?.[0]?.variantName,
        quantity: item.quantity,
      })),
      form.includePaperBag || form.deliveryMethod === "GOSEND"
    ).total;
    return subtotal + bagTotal;
  }, [form.deliveryMethod, form.includePaperBag, items, subtotal]);

  React.useEffect(() => {
    if (isPapanBungaOnly && form.deliveryMethod !== "FIORISCE_DELIVERY") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setForm((prev) => ({ ...prev, deliveryMethod: "FIORISCE_DELIVERY" }));
    } else if (!isPapanBungaOnly && form.deliveryMethod === "FIORISCE_DELIVERY") {
      setForm((prev) => ({ ...prev, deliveryMethod: "PICKUP" }));
    }
  }, [isPapanBungaOnly, form.deliveryMethod]);

  const set =
    <K extends keyof CreateOrderFormData>(key: K) =>
    (v: CreateOrderFormData[K]) =>
      setForm((prev) => ({ ...prev, [key]: v }));

  const handleSelectAddress = (addr: AddressData) => {
    setSelectedAddressId(addr.id);
  };

  const handleUseNew = () => {
    setSelectedAddressId(null);
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (status !== "authenticated") {
      trackEvent("checkout_login_required", {
        cart_subtotal: subtotal,
        item_count: itemCount,
      });
      toast.error("Please log in to checkout.");
      return;
    }
    if (items.length === 0) {
      toast.error("Your cart is empty.");
      return;
    }

    const pickupError = getPickupValidationMessage(
      form.deliveryDate,
      form.deliveryTime,
      openPickupDateSet,
      dictionary.checkout.errors
    );
    if (pickupError) {
      trackEvent("checkout_validation_failed", {
        reason: pickupError,
        delivery_method: form.deliveryMethod,
        cart_subtotal: subtotal,
        item_count: itemCount,
      });
      toast.error(pickupError);
      return;
    }

    // Open terms modal instead of processing directly
    trackEvent("checkout_submitted", {
      delivery_method: form.deliveryMethod,
      cart_subtotal: subtotal,
      item_count: itemCount,
      category_mix: categoryMix,
      include_paper_bag: form.includePaperBag || form.deliveryMethod === "GOSEND",
      has_message_card: Boolean(form.messageCard?.trim()),
      selected_item_count: items.length,
    });
    setIsTermsModalOpen(true);
  };

  const processOrder = async () => {
    setIsTermsModalOpen(false);
    setIsProcessing(true);
    let isRedirectingToPayment = false;

    try {
      const payload = {
        ...form,
        checkoutAttemptId: checkoutAttemptId.get() ?? crypto.randomUUID(),
        addressId: selectedAddressId,
        selectedItemIds: items.map((i) => i.id),
      };
      checkoutAttemptId.set(payload.checkoutAttemptId);
      checkoutAttemptId.persist();
      const result = await createOrder(payload);

      if (result.error) {
        trackEvent("order_create_failed", {
          reason: result.errorCode ?? "unknown_order_error",
          delivery_method: form.deliveryMethod,
          cart_subtotal: subtotal,
          item_count: itemCount,
        });
        toast.error(result.error);
        if (result.errorCode !== "CHECKOUT_IN_PROGRESS") checkoutAttemptId.clear();
        else if (result.orderNumber) router.push(`/orders/${result.orderNumber}`);
        await refetch();
        return;
      }

      trackEvent("order_created", {
        order_number: result.orderNumber,
        delivery_method: form.deliveryMethod,
        cart_subtotal: subtotal,
        item_count: itemCount,
        category_mix: categoryMix,
        include_paper_bag: form.includePaperBag || form.deliveryMethod === "GOSEND",
        has_message_card: Boolean(form.messageCard?.trim()),
        payment_provider: "doku",
        payment_redirect_available: Boolean(result.paymentUrl),
      });
      checkoutAttemptId.clear();
      toast.success("Order placed successfully! Redirecting…");
      if (result.paymentUrl) {
        isRedirectingToPayment = true;
        trackEvent("payment_redirect_started", {
          order_number: result.orderNumber,
          payment_provider: "doku",
          cart_subtotal: subtotal,
          item_count: itemCount,
        });
        window.location.assign(result.paymentUrl);
        return;
      }

      await refetch();
      router.push(`/orders/${result.orderNumber}`);
    } catch {
      checkoutAttemptId.persist();
      trackEvent("order_create_failed", {
        reason: "unexpected_client_error",
        delivery_method: form.deliveryMethod,
        cart_subtotal: subtotal,
        item_count: itemCount,
      });
      toast.error("Something went wrong. Please try again.");
    } finally {
      if (!isRedirectingToPayment) {
        setIsProcessing(false);
      }
    }
  };

  // ── Auth guard ──────────────────────────────────────────────────────────
  if (status === "unauthenticated") {
    return (
      <div className="min-h-screen bg-cornsilk-50 dark:bg-neutral-950 flex items-center justify-center">
        <div className="text-center space-y-4 px-4">
          <h2 className="text-h4 font-fraunces font-semibold text-neutral-900 dark:text-cornsilk-100">
            Sign in to checkout
          </h2>
          <p className="text-b4 font-inter text-neutral-500 dark:text-neutral-400">
            Please log in to checkout.
          </p>
          <Button variant="primary" asChild>
            <Link href={`/login?callbackUrl=${encodeURIComponent(checkoutPath)}`}>Sign In</Link>
          </Button>
        </div>
      </div>
    );
  }

  // ── Empty cart guard ────────────────────────────────────────────────────
  if (!cartLoading && !isProcessing && items.length === 0) {
    return (
      <div className="min-h-screen bg-cornsilk-50 dark:bg-neutral-950 flex items-center justify-center">
        <div className="text-center space-y-4 px-4">
          <h2 className="text-h2 font-fraunces font-semibold text-neutral-900 dark:text-cornsilk-100">
            {dictionary.cart.emptyTitle}
          </h2>
          <p className="text-b4 font-inter text-neutral-500 dark:text-neutral-400">
            Add some beautiful bouquets before checking out.
          </p>
          <Button variant="primary" asChild>
            <Link href="/shop">{dictionary.cart.browseBouquets}</Link>
          </Button>
        </div>
      </div>
    );
  }

  const isAddressFormVisible = selectedAddressId === null || addresses.length === 0;

  return (
    <div className="min-h-screen bg-cornsilk-50 pb-36 dark:bg-neutral-950 lg:pb-20">
      {isProcessing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-cornsilk-50/85 backdrop-blur-sm dark:bg-neutral-950/85">
          <div className="flex flex-col items-center gap-4 rounded-2xl border border-cornsilk-200 bg-white px-8 py-6 text-center shadow-lg dark:border-neutral-800 dark:bg-neutral-900">
            <Loader2 className="h-7 w-7 animate-spin text-blush-500" />
            <div>
              <p className="text-b4 font-inter font-semibold text-neutral-900 dark:text-cornsilk-100">
                {dictionary.checkout.processing}
              </p>
              <p className="text-b6 font-inter text-neutral-500 dark:text-neutral-400">
                Keep this page open while we redirect you.
              </p>
            </div>
          </div>
        </div>
      )}
      {/* Minimal Header */}

      <div className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-6xl pt-8 sm:pt-12">
        <Link
          href="/cart"
          className="flex mb-4 items-center gap-2 group text-b4 font-inter text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-cornsilk-100 transition-colors"
        >
          <ChevronLeft className="h-4 w-4 group-hover:-translate-x-1 transform transition-all" />
          Back to Cart
        </Link>
        <form
          id="checkout-form"
          onSubmit={handlePlaceOrder}
          className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12"
        >
          {/* Left Column: Forms */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-8">
            {/* 1. Contact Information — pre-filled from profile */}
            <section className="bg-white dark:bg-neutral-900 rounded-3xl p-6 sm:p-8 border border-cornsilk-200 dark:border-neutral-800 shadow-sm">
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-h5 font-fraunces font-semibold text-neutral-900 dark:text-cornsilk-100">
                  {dictionary.checkout.contactInfo}
                </h2>
                {profile && (
                  <Link
                    href="/profile"
                    className="text-b6 font-inter text-blush-500 hover:text-blush-600 hover:underline underline-offset-4 transition-colors"
                  >
                    Edit in Profile →
                  </Link>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field
                  id="firstName"
                  label="First Name"
                  required
                  value={form.firstName}
                  onChange={set("firstName")}
                  placeholder="Jane"
                />
                <Field
                  id="lastName"
                  label="Last Name"
                  required
                  value={form.lastName}
                  onChange={set("lastName")}
                  placeholder="Doe"
                />
                <Field
                  id="email"
                  label={dictionary.common.emailAddress}
                  required
                  type="email"
                  value={form.email}
                  onChange={set("email")}
                  placeholder="jane@example.com"
                  className="sm:col-span-2"
                />
                <Field
                  id="phone"
                  label={dictionary.common.phoneNumber}
                  required
                  type="tel"
                  value={form.phone}
                  onChange={set("phone")}
                  placeholder="+62 812 3456 7890"
                  className="sm:col-span-2"
                />
              </div>
            </section>

            {/* 2. Delivery Method & Customization */}
            <section className="bg-white dark:bg-neutral-900 rounded-3xl p-6 sm:p-8 border border-cornsilk-200 dark:border-neutral-800 shadow-sm space-y-6">
              <h2 className="text-h5 font-fraunces font-semibold text-neutral-900 dark:text-cornsilk-100">
                {dictionary.checkout.deliveryCustomization}
              </h2>

              <div className="space-y-4">
                <Label className="text-b5">{dictionary.checkout.deliveryMethod}</Label>
                {isPapanBungaOnly ? (
                  <div className="p-4 bg-blush-50 dark:bg-blush-950/30 text-blush-800 dark:text-blush-200 rounded-xl border border-blush-200 dark:border-blush-900">
                    <p className="font-semibold mb-1">{dictionary.checkout.freeDelivery}</p>
                    <p className="text-sm">
                      Papan Bunga includes free delivery. Please provide the delivery address below.
                    </p>
                  </div>
                ) : (
                  <>
                    <RadioGroup
                      value={form.deliveryMethod}
                      onValueChange={(val: "PICKUP" | "GOSEND") => {
                        set("deliveryMethod")(val);
                        trackEvent("checkout_delivery_method_selected", {
                          delivery_method: val,
                          cart_subtotal: subtotal,
                          item_count: itemCount,
                        });
                      }}
                      className="grid grid-cols-1 sm:grid-cols-2 gap-4"
                    >
                      <div
                        className={`flex items-center space-x-3 border p-4 rounded-xl cursor-pointer ${form.deliveryMethod === "PICKUP" ? "border-blush-500 bg-blush-50 dark:bg-blush-900/10" : "border-neutral-200 dark:border-neutral-700"}`}
                      >
                        <RadioGroupItem value="PICKUP" id="delivery-pickup" />
                        <Label htmlFor="delivery-pickup" className="cursor-pointer flex-1">
                          Pick Up
                          <p className="text-b6 text-neutral-500 font-normal mt-1">
                            Pick up at our store
                          </p>
                        </Label>
                      </div>
                      <div
                        className={`flex items-center space-x-3 border p-4 rounded-xl cursor-pointer ${form.deliveryMethod === "GOSEND" ? "border-blush-500 bg-blush-50 dark:bg-blush-900/10" : "border-neutral-200 dark:border-neutral-700"}`}
                      >
                        <RadioGroupItem value="GOSEND" id="delivery-gosend" />
                        <Label htmlFor="delivery-gosend" className="cursor-pointer flex-1">
                          {hasItemAboveL ? "GoCar / GrabCar" : "GoSend"}
                          <p className="text-b6 text-neutral-500 font-normal mt-1">
                            {hasItemAboveL
                              ? "Order a car for large items"
                              : dictionary.checkout.gosend}
                          </p>
                        </Label>
                      </div>
                    </RadioGroup>

                    {form.deliveryMethod === "GOSEND" && (
                      <div className="p-4 bg-blue-50 dark:bg-blue-950/30 text-blue-800 dark:text-blue-200 rounded-xl text-sm mt-2">
                        <p className="font-semibold mb-1">
                          {dictionary.checkout.gosendInstruction}
                        </p>
                        <p>
                          {hasItemAboveL
                            ? "Please order a GoCar / GrabCar yourself to pick up the large flowers at our store."
                            : "Please order a GoSend / GrabExpress courier yourself to pick up the flowers at our store."}
                        </p>
                        <a
                          href="https://maps.app.goo.gl/4HAzwzqoAbfYGrbR8"
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 mt-2 text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          <MapPin className="h-4 w-4" /> {dictionary.checkout.openMaps}
                        </a>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div className="flex flex-col space-y-2">
                  <Label htmlFor="deliveryDate">{dictionary.checkout.pickupDate}</Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant={"outline"}
                        className={cn(
                          "w-full justify-start text-left font-normal h-10 border-cornsilk-400 bg-cornsilk-100 dark:bg-neutral-800 dark:border-neutral-700 text-b4 font-inter text-neutral-900 dark:text-neutral-300",
                          !form.deliveryDate && "text-muted-foreground"
                        )}
                      >
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {form.deliveryDate ? (
                          format(new Date(`${form.deliveryDate}T12:00:00`), "PPP")
                        ) : (
                          <span>Pick a date</span>
                        )}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={
                          form.deliveryDate ? new Date(`${form.deliveryDate}T12:00:00`) : undefined
                        }
                        onSelect={(date) => {
                          const deliveryDate = date ? format(date, "yyyy-MM-dd") : "";
                          set("deliveryDate")(deliveryDate);
                          trackEvent("checkout_delivery_date_selected", {
                            delivery_date: deliveryDate,
                            delivery_method: form.deliveryMethod,
                          });
                        }}
                        disabled={(date) => {
                          const dateKey = format(date, "yyyy-MM-dd");
                          return (
                            !isDateKeyInPickupWindow(dateKey) || !openPickupDateSet.has(dateKey)
                          );
                        }}
                      />
                    </PopoverContent>
                  </Popover>
                </div>

                <div className="flex flex-col space-y-2">
                  <Label htmlFor="deliveryTime">{dictionary.checkout.pickupTime}</Label>
                  <Select
                    value={form.deliveryTime}
                    onValueChange={(deliveryTime) => {
                      set("deliveryTime")(deliveryTime);
                      trackEvent("checkout_delivery_time_selected", {
                        delivery_time: deliveryTime,
                        delivery_method: form.deliveryMethod,
                      });
                    }}
                  >
                    <SelectTrigger
                      data-testid="checkout-time"
                      className={cn(
                        "h-10 w-full border-cornsilk-400 bg-cornsilk-100 dark:bg-neutral-800 dark:border-neutral-700 text-b4 font-inter text-neutral-900 dark:text-neutral-300",
                        !form.deliveryTime && "text-muted-foreground"
                      )}
                    >
                      <div className="flex items-center">
                        <Clock className="mr-2 h-4 w-4 text-neutral-500" />
                        <SelectValue placeholder="Select a time" />
                      </div>
                    </SelectTrigger>
                    <SelectContent>
                      {(() => {
                        const timeOptions = [];
                        for (let h = 10; h <= 20; h++) {
                          for (let m = 0; m < 60; m += 15) {
                            if (h === 20 && m > 0) continue;
                            const timeString = `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}`;
                            timeOptions.push(timeString);
                          }
                        }
                        return timeOptions.map((time) => (
                          <SelectItem key={time} value={time}>
                            {time}
                          </SelectItem>
                        ));
                      })()}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Same-day order warning */}
              {form.deliveryDate === getJakartaDateKey() && (
                <div className="flex items-start gap-3 p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-sm">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-500" />
                  <div>
                    <p className="font-semibold font-inter mb-0.5">
                      {dictionary.checkout.sameDayWarning.title}
                    </p>
                    <p className="font-inter leading-relaxed">
                      {dictionary.checkout.sameDayWarning.bodyBefore}
                      <span className="font-semibold">
                        {dictionary.checkout.sameDayWarning.highlight}
                      </span>
                      {dictionary.checkout.sameDayWarning.bodyAfter}
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-2 pt-2">
                <Label htmlFor="messageCard" className="flex justify-between items-end">
                  <span>{dictionary.checkout.messageCard}</span>
                  <span
                    className={`text-xs ${(form.messageCard?.match(/\\S+/g)?.length || 0) > 30 ? "text-red-500 font-bold" : "text-neutral-400"}`}
                  >
                    {form.messageCard?.match(/\\S+/g)?.length || 0} / 30 words
                  </span>
                </Label>
                <Textarea
                  id="messageCard"
                  placeholder={dictionary.checkout.messagePlaceholder}
                  rows={3}
                  value={form.messageCard}
                  onChange={(e) => set("messageCard")(e.target.value)}
                />
              </div>

              {!isPapanBungaOnly && (
                <div className="flex items-start gap-3 pt-2">
                  <Checkbox
                    id="includePaperBag"
                    checked={form.deliveryMethod === "GOSEND" || form.includePaperBag}
                    disabled={form.deliveryMethod === "GOSEND"}
                    onCheckedChange={(c) => {
                      const includePaperBag = !!c;
                      set("includePaperBag")(includePaperBag);
                      trackEvent("checkout_paper_bag_toggled", {
                        include_paper_bag: includePaperBag,
                        cart_subtotal: subtotal,
                        item_count: itemCount,
                      });
                    }}
                    className="mt-1"
                  />
                  <div>
                    <Label
                      htmlFor="includePaperBag"
                      className="cursor-pointer font-medium text-neutral-900 dark:text-neutral-100"
                    >
                      {dictionary.checkout.includePaperBag}
                    </Label>
                    <p className="text-b6 text-neutral-500 mt-0.5">
                      Required for GoSend. Size adjusts automatically.
                    </p>
                  </div>
                </div>
              )}
            </section>

            {/* 3. Shipping Address */}
            {isPapanBungaOnly && (
              <section className="bg-white dark:bg-neutral-900 rounded-3xl p-6 sm:p-8 border border-cornsilk-200 dark:border-neutral-800 shadow-sm">
                <h2 className="text-h5 font-fraunces font-semibold text-neutral-900 dark:text-cornsilk-100 mb-6">
                  {dictionary.checkout.shippingAddress}
                </h2>

                {/* Saved address picker */}
                <SavedAddressPicker
                  addresses={addresses}
                  selectedId={selectedAddressId}
                  onSelect={handleSelectAddress}
                  onUseNew={handleUseNew}
                />

                {/* Manual address form — shown when "new address" or no saved addresses */}
                {isAddressFormVisible && (
                  <div
                    className={`space-y-4 ${addresses.length > 0 ? "mt-6 pt-6 border-t border-neutral-100 dark:border-neutral-800" : ""}`}
                  >
                    {addresses.length > 0 && (
                      <p className="text-b6 font-inter font-semibold uppercase tracking-widest text-neutral-400 dark:text-neutral-500">
                        New address details
                      </p>
                    )}
                    <Field
                      id="address"
                      label={dictionary.checkout.streetAddress}
                      required
                      value={form.address || ""}
                      onChange={set("address")}
                      placeholder="Jl. Sudirman No. 1"
                    />
                    <Field
                      id="apartment"
                      label={dictionary.checkout.apartment}
                      value={form.apartment ?? ""}
                      onChange={set("apartment")}
                      placeholder="Tower A, Unit 12"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Field
                        id="city"
                        label={dictionary.checkout.city}
                        required
                        value={form.city || ""}
                        onChange={set("city")}
                        placeholder="Jakarta Selatan"
                      />
                      <Field
                        id="postalCode"
                        label={dictionary.checkout.postalCode}
                        required
                        value={form.postalCode || ""}
                        onChange={set("postalCode")}
                        placeholder="12190"
                      />
                    </div>
                  </div>
                )}

                {/* When saved address is selected — show read-only preview with edit hint */}
                {!isAddressFormVisible && selectedAddressId && (
                  <div className="mt-6 pt-6 border-t border-neutral-100 dark:border-neutral-800 space-y-4">
                    {/* Still allow editing address + apartment for this order */}
                    <Field
                      id="apartment"
                      label={dictionary.checkout.apartment}
                      value={form.apartment ?? ""}
                      onChange={set("apartment")}
                      placeholder="Tower A, Unit 12"
                    />
                  </div>
                )}
              </section>
            )}

            {/* 4. Payment note */}
            <section className="bg-white dark:bg-neutral-900 rounded-3xl p-6 sm:p-8 border border-cornsilk-200 dark:border-neutral-800 shadow-sm">
              <h2 className="text-h5 font-fraunces font-semibold text-neutral-900 dark:text-cornsilk-100 mb-4">
                {dictionary.checkout.payment}
              </h2>
              <div className="flex items-center gap-3 p-4 rounded-2xl bg-cornsilk-50 dark:bg-neutral-800 border border-cornsilk-200 dark:border-neutral-700">
                <CreditCard className="h-5 w-5 text-camel-600 dark:text-camel-400 shrink-0" />
                <div className="space-y-1">
                  <p className="text-b5 font-inter font-semibold text-neutral-900 dark:text-cornsilk-100">
                    {dictionary.checkout.digitalPayments}
                  </p>
                  <p className="text-b5 font-inter text-neutral-700 dark:text-neutral-300">
                    {dictionary.checkout.paymentDescription}
                  </p>
                </div>
              </div>
            </section>
          </div>

          {/* Right Column: Order Summary */}
          <div className="lg:col-span-5 xl:col-span-4 space-y-4 lg:sticky lg:top-24 lg:self-start">
            <OrderSummaryPanel
              isLoading={cartLoading || status === "loading"}
              subtotal={subtotal}
              items={items}
              deliveryMethod={form.deliveryMethod}
              includePaperBag={form.includePaperBag}
            />

            <Button
              type="submit"
              disabled={isProcessing || cartLoading || items.length === 0}
              variant="primary"
              className="hidden w-full rounded-2xl py-5 font-inter text-b4 font-semibold shadow-md transition-all active:scale-[0.98] lg:flex"
            >
              {isProcessing || cartLoading ? (
                <>
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                  {dictionary.checkout.processing}
                </>
              ) : (
                dictionary.checkout.placeOrder
              )}
            </Button>
          </div>
        </form>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-cornsilk-300 bg-white/95 px-4 py-3 shadow-[0_-8px_30px_rgba(0,0,0,0.08)] backdrop-blur dark:border-neutral-800 dark:bg-neutral-950/95 lg:hidden">
        <div className="mx-auto flex max-w-6xl items-center gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-b6 text-neutral-500 dark:text-neutral-400">Total</p>
            <p className="truncate font-jetbrains text-b4 font-semibold text-neutral-900 dark:text-cornsilk-100">
              {formatPrice(checkoutTotal)}
            </p>
          </div>
          <Button
            type="submit"
            form="checkout-form"
            disabled={isProcessing || cartLoading || items.length === 0}
            variant="primary"
            className="min-w-40 rounded-xl"
          >
            {isProcessing || cartLoading ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              dictionary.checkout.placeOrder
            )}
          </Button>
        </div>
      </div>

      <Dialog
        open={isTermsModalOpen}
        onOpenChange={(open) => {
          setIsTermsModalOpen(open);
          if (!open) setIsTermsAccepted(false);
        }}
      >
        <DialogContent className="sm:max-w-125">
          <DialogHeader>
            <DialogTitle className="font-fraunces text-h4 text-neutral-900 dark:text-cornsilk-100">
              {t.title}
            </DialogTitle>
            <DialogDescription className="font-inter text-b5">{t.mustRead}</DialogDescription>
          </DialogHeader>

          <ScrollArea className="h-75 max-md:h-50 rounded-md border border-neutral-200 dark:border-neutral-800 p-4">
            <ul className="space-y-4">
              {t.rules.map((rule, index) => (
                <li
                  key={index}
                  className="flex gap-3 text-b5 text-neutral-700 dark:text-neutral-300"
                >
                  <div className="shrink-0 mt-0.5">
                    <div className="w-5 h-5 rounded-full bg-olive-100 dark:bg-olive-900/30 text-olive-800 dark:text-olive-300 flex items-center justify-center font-fraunces text-b6">
                      {index + 1}
                    </div>
                  </div>
                  <span>{rule}</span>
                </li>
              ))}
            </ul>
          </ScrollArea>

          <div className="flex items-center space-x-3">
            <Checkbox
              id="accept-terms"
              checked={isTermsAccepted}
              onCheckedChange={(checked) => setIsTermsAccepted(!!checked)}
              className="mt-1"
            />
            <label
              htmlFor="accept-terms"
              className="text-b4 max-md:text-b5 font-inter font-medium text-neutral-900 dark:text-neutral-100 leading-tight cursor-pointer"
            >
              I have read and agree to the Terms and Conditions
            </label>
          </div>

          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <Button variant="ghost">{dictionary.common.cancel}</Button>
            </DialogClose>
            <Button
              variant="primary"
              disabled={!isTermsAccepted || isProcessing}
              onClick={processOrder}
            >
              {isProcessing ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Processing...
                </>
              ) : (
                "Confirm & Pay"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
