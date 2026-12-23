import { z } from "zod";
import { uuid } from "./contracts";
const image = z.union([z.literal(""), z.url().refine((v) => v.startsWith("https://"))]).optional();
const name = z.string().trim().min(1).max(100),
  slug = z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const categorySchema = z.object({
  name,
  slug,
  description: z.string().max(5000).optional(),
});
export const tagSchema = categorySchema.extend({
  type: z.enum(["GENERAL", "COLOR", "FLOWER", "OCCASION"]).default("GENERAL"),
});
export const adminProductSchema = z.object({
  name: z.string().trim().min(1).max(255),
  slug,
  categoryId: uuid,
  price: z.number().int().nonnegative().max(9999999999),
  description: z.string().max(20000).optional(),
  isAvailable: z.boolean().optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
  imageUrl: image,
  variants: z
    .array(
      z.object({
        id: uuid.optional(),
        variantName: name,
        additionalPrice: z.number().int().nonnegative().max(9999999999),
        isAvailable: z.boolean().optional(),
        imageUrl: image,
        stemsQuantity: z.number().int().positive().max(10000).nullish(),
      })
    )
    .max(100)
    .optional(),
  tagIds: z.array(uuid).max(100).optional(),
});
export const newsSchema = z.object({
  title: z.string().trim().min(1).max(255),
  slug,
  content: z.string().max(200000),
  excerpt: z.string().max(5000).optional(),
  imageUrl: image,
  isPublished: z.boolean().optional(),
});
