import { z } from "zod";
export const DELIVERY_METHODS = ["PICKUP", "GOSEND", "FIORISCE_DELIVERY"] as const;
export type CheckoutDeliveryMethod = (typeof DELIVERY_METHODS)[number];

export interface CheckoutInput {
  checkoutAttemptId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address?: string;
  apartment?: string;
  city?: string;
  postalCode?: string;
  addressId?: string | null;
  deliveryMethod: CheckoutDeliveryMethod;
  deliveryDate: string;
  deliveryTime?: string;
  messageCard?: string;
  includePaperBag: boolean;
  selectedItemIds?: string[];
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export function validateCheckoutInput(formData: CheckoutInput) {
  if (
    !formData ||
    typeof formData !== "object" ||
    typeof formData.firstName !== "string" ||
    typeof formData.lastName !== "string" ||
    typeof formData.email !== "string" ||
    typeof formData.phone !== "string" ||
    (formData.selectedItemIds !== undefined && !Array.isArray(formData.selectedItemIds))
  )
    return "Invalid checkout input.";
  if (!UUID_PATTERN.test(formData.checkoutAttemptId ?? "")) {
    return "Invalid checkout attempt. Please refresh and try again.";
  }
  if (!(DELIVERY_METHODS as readonly string[]).includes(formData.deliveryMethod)) {
    return "Invalid delivery method.";
  }
  if (!isValidDate(formData.deliveryDate ?? "")) return "Please select a valid date.";
  if (!TIME_PATTERN.test(formData.deliveryTime ?? "")) return "Please select a valid time.";
  if (!formData.firstName?.trim() || formData.firstName.trim().length > 100) {
    return "Please enter a valid first name.";
  }
  if (!formData.lastName?.trim() || formData.lastName.trim().length > 100) {
    return "Please enter a valid last name.";
  }
  if (!EMAIL_PATTERN.test(formData.email?.trim() ?? "") || formData.email.length > 255) {
    return "Please enter a valid email address.";
  }
  const phoneDigits = formData.phone?.replace(/\D/g, "") ?? "";
  if (phoneDigits.length < 9 || phoneDigits.length > 15) {
    return "Please enter a valid phone number.";
  }
  if (typeof formData.includePaperBag !== "boolean") return "Invalid paper bag selection.";
  if ((formData.messageCard?.length ?? 0) > 500) {
    return "Message card text must be 500 characters or fewer.";
  }
  if ((formData.messageCard?.trim().match(/\S+/g)?.length ?? 0) > 30) {
    return "Message card text must be 30 words or fewer.";
  }
  if ((formData.apartment?.length ?? 0) > 200) return "Apartment details are too long.";
  if ((formData.selectedItemIds?.length ?? 0) > 100) return "Too many checkout items.";
  if (formData.selectedItemIds?.some((id) => !UUID_PATTERN.test(id))) {
    return "Invalid cart selection.";
  }
  if (formData.addressId && !UUID_PATTERN.test(formData.addressId)) {
    return "Invalid saved address.";
  }
  if (formData.deliveryMethod === "FIORISCE_DELIVERY" && !formData.addressId) {
    if (!formData.address?.trim() || formData.address.length > 500) {
      return "Please enter a valid delivery address.";
    }
    if (!formData.city?.trim() || formData.city.length > 100) {
      return "Please enter a valid city.";
    }
    if (!formData.postalCode?.trim() || formData.postalCode.length > 10) {
      return "Please enter a valid postal code.";
    }
  }
  return null;
}

export const checkoutSchema = z
  .object({
    checkoutAttemptId: z.string().uuid(),
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().min(1).max(100),
    email: z.string().trim().max(255),
    phone: z.string().trim().max(20),
    address: z.string().max(500).optional(),
    apartment: z.string().max(200).optional(),
    city: z.string().max(100).optional(),
    postalCode: z.string().max(10).optional(),
    addressId: z.string().uuid().nullish(),
    deliveryMethod: z.string(),
    deliveryDate: z.string(),
    deliveryTime: z.string().optional(),
    messageCard: z.string().max(500).optional(),
    includePaperBag: z.boolean(),
    selectedItemIds: z.array(z.string().uuid()).max(100).optional(),
  })
  .transform((v) => ({ ...v, deliveryMethod: v.deliveryMethod as CheckoutDeliveryMethod }));
