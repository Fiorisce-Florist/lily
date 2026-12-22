import { z } from "zod";

export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400
  ) {
    super(message);
  }
}
export const uuid = z.string().uuid();
export const cartLineSchema = z.object({
  productId: uuid,
  quantity: z.number().int().min(1).max(10).default(1),
  variantId: uuid.nullish().transform((v) => v ?? null),
});
export const cartMergeSchema = z.object({ mergeId: uuid, items: z.array(cartLineSchema).max(100) });
export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
export const fulfillmentSchema = z.enum(["PROCESSING", "SHIPPED", "COMPLETED"]);
export const profileSchema = z.object({
  name: z.string().trim().min(1).max(100),
  phone: z.string().trim().max(20).optional(),
});
export const addressSchema = z.object({
  id: uuid.optional(),
  recipientName: z.string().trim().min(1).max(100),
  phone: z.string().trim().min(9).max(20),
  address: z.string().trim().min(1).max(500),
  city: z.string().trim().min(1).max(100),
  postalCode: z.string().trim().min(1).max(10),
});
export function errorMessage(error: unknown) {
  if (error instanceof AppError) return error.message;
  if (error instanceof z.ZodError) return "Invalid request. Please check your input.";
  return "The request could not be completed. Please try again.";
}
