import { z } from "zod";
export const dokuNotificationSchema = z.object({
  order: z.object({
    invoice_number: z.string().min(1).max(50),
    amount: z.coerce.number().finite().nonnegative(),
    status: z.string().max(50).optional(),
  }),
  transaction: z
    .object({
      status: z.string().max(50).optional(),
      date: z.string().datetime({ offset: true }).optional(),
    })
    .optional(),
  channel: z.object({ id: z.string().max(100) }).optional(),
});
