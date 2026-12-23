import "server-only";
import { randomUUID } from "node:crypto";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import sharp from "sharp";
import { z } from "zod";
import { AppError } from "@/lib/contracts";
import { MAX_MEDIA_BYTES, MEDIA_TYPES, mediaExtensions } from "@/lib/media-upload";
import { r2Config } from "./r2";

const uploadSchema = z.object({
  purpose: z.enum(["products", "news"]),
  contentType: z.enum(MEDIA_TYPES),
  size: z.number().int().positive().max(MAX_MEDIA_BYTES),
});
const finalizeSchema = uploadSchema.extend({ uploadId: z.uuid() });

function keys(userId: string, input: z.infer<typeof finalizeSchema>) {
  const suffix = `${input.uploadId}.${mediaExtensions[input.contentType]}`;
  return {
    stagingKey: `pending/${userId}/${input.purpose}/${suffix}`,
    publicKey: `${input.purpose}/${suffix}`,
  };
}

export async function signMediaUpload(userId: string, raw: unknown) {
  const input = { ...uploadSchema.parse(raw), uploadId: randomUUID() };
  const { client, privateBucket } = r2Config();
  const { stagingKey } = keys(userId, input);
  const uploadUrl = await getSignedUrl(
    client,
    new PutObjectCommand({
      Bucket: privateBucket,
      Key: stagingKey,
      ContentType: input.contentType,
      ContentLength: input.size,
      IfNoneMatch: "*",
    }),
    {
      expiresIn: 300,
      signableHeaders: new Set(["content-type", "content-length", "if-none-match"]),
    }
  );
  return { uploadUrl, uploadId: input.uploadId };
}

export async function finalizeMediaUpload(userId: string, raw: unknown) {
  const input = finalizeSchema.parse(raw);
  const { client, privateBucket, mediaBucket, baseUrl } = r2Config();
  const { stagingKey, publicKey } = keys(userId, input);
  const url = `${baseUrl}/${publicKey}`;
  const existing = await client
    .send(new HeadObjectCommand({ Bucket: mediaBucket, Key: publicKey }))
    .catch((error) => {
      if (error.$metadata?.httpStatusCode === 404) return null;
      throw error;
    });
  if (existing) {
    if (existing.Metadata?.uploader !== userId)
      throw new AppError("FORBIDDEN", "Upload does not belong to this admin.", 403);
    return { url };
  }
  const head = await client.send(new HeadObjectCommand({ Bucket: privateBucket, Key: stagingKey }));
  if (
    head.ContentLength !== input.size ||
    head.ContentLength > MAX_MEDIA_BYTES ||
    head.ContentType !== input.contentType
  )
    throw new AppError("INVALID_IMAGE", "Invalid image size or type.");
  const object = await client.send(
    new GetObjectCommand({ Bucket: privateBucket, Key: stagingKey, IfMatch: head.ETag })
  );
  const bytes = Buffer.from(await object.Body!.transformToByteArray());
  const image = sharp(bytes, { limitInputPixels: 40_000_000 });
  const metadata = await image.metadata().catch(() => null);
  const format = input.contentType === "image/jpeg" ? "jpeg" : mediaExtensions[input.contentType];
  if (
    bytes.length !== input.size ||
    metadata?.format !== format ||
    !metadata.width ||
    !metadata.height
  )
    throw new AppError("INVALID_IMAGE", "Invalid image file.");
  await image.stats().catch(() => {
    throw new AppError("INVALID_IMAGE", "Image could not be decoded.");
  });
  await client
    .send(
      new PutObjectCommand({
        Bucket: mediaBucket,
        Key: publicKey,
        Body: bytes,
        ContentType: input.contentType,
        CacheControl: "public, max-age=31536000, immutable",
        Metadata: { uploader: userId },
        IfNoneMatch: "*",
      })
    )
    .catch((error) => {
      if (error.$metadata?.httpStatusCode !== 412) throw error;
    });
  await client
    .send(new DeleteObjectCommand({ Bucket: privateBucket, Key: stagingKey }))
    .catch(() => undefined);
  return { url };
}
