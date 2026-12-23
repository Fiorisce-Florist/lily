import { z } from "zod";
export const customerSnapshotSchema = z.object({
  id: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  email: z.string(),
  phone: z.string(),
  address: z.string().optional(),
  city: z.string().optional(),
  postalCode: z.string().optional(),
});
export const addressSnapshotSchema = z.object({
  recipientName: z.string(),
  phone: z.string(),
  address: z.string(),
  city: z.string(),
  postalCode: z.string(),
});
export function readAddressSnapshot(value: unknown) {
  const result = addressSnapshotSchema.safeParse(value);
  return result.success ? result.data : null;
}
