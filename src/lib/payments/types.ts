export interface CheckoutCustomer {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address?: string;
  city?: string;
  postalCode?: string;
}

export interface CheckoutLineItem {
  id: string;
  name: string;
  quantity: number;
  price: number;
  imageUrl?: string;
}

export interface CreateCheckoutInput {
  requestId?: string;
  orderNumber: string;
  amount: number;
  customer: CheckoutCustomer;
  lineItems: CheckoutLineItem[];
  successUrl: string;
  notificationUrl: string;
}

export interface CreateCheckoutResult {
  provider: string;
  checkoutUrl: string;
  transactionId: string;
  raw: unknown;
}

export interface PaymentProvider {
  readonly method: string;
  getStatus(
    identifier: string
  ): Promise<{ status: string; amount: number; method: string; paidAt?: Date } | null>;
  createCheckout(input: CreateCheckoutInput): Promise<CreateCheckoutResult>;
}

/** No provider request was dispatched; the cart can safely be released. */
export class PaymentConfigurationError extends Error {}
