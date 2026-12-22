import { v2 as cloudinary } from "cloudinary";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/server/auth";
import { readBody, httpError } from "@/server/http";
import { z } from "zod";

cloudinary.config({
  cloud_name: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

export async function POST(request: Request) {
  try {
    await requireAdmin();
    const { paramsToSign } = z
      .object({
        paramsToSign: z
          .object({
            folder: z.enum(["fiorisce/products", "fiorisce/news"]),
            timestamp: z.number().int().positive(),
            source: z.string().max(100).optional(),
            upload_preset: z.string().max(100).optional(),
          })
          .strict(),
      })
      .parse(await readBody(request));
    const signature = cloudinary.utils.api_sign_request(
      paramsToSign,
      process.env.CLOUDINARY_API_SECRET!
    );

    return NextResponse.json({ signature });
  } catch (error) {
    return httpError(error);
  }
}
