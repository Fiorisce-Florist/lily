export interface OrderItemData {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  image?: string;
  variantName?: string | null;
}

export interface OrderData {
  id: string;
  orderNumber: string;
  subtotal: number;
  shippingCost: number;
  totalAmount: number;
  status: import("@prisma/client").OrderStatus;
  deliveryMethod: string;
  deliveryDate: string | null;
  deliveryTime: string | null;
  messageCard: string | null;
  includePaperBag: boolean;
  createdAt: string;
  items: OrderItemData[];
  address?: {
    recipientName: string;
    phone: string;
    address: string;
    city: string;
    postalCode: string;
  } | null;
  payment?: {
    status: string;
    paymentMethod: string;
    transactionId: string | null;
    receiptUrl: string | null;
    checkoutUrl: string | null;
  } | null;
}
