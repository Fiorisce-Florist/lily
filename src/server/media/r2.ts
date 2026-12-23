import { S3Client } from "@aws-sdk/client-s3";

export function r2Config() {
  const {
    R2_ACCOUNT_ID,
    R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY,
    R2_MEDIA_BUCKET,
    R2_PRIVATE_BUCKET,
    R2_PUBLIC_BASE_URL,
  } = process.env;
  if (
    !R2_ACCOUNT_ID ||
    !R2_ACCESS_KEY_ID ||
    !R2_SECRET_ACCESS_KEY ||
    !R2_MEDIA_BUCKET ||
    !R2_PRIVATE_BUCKET ||
    !R2_PUBLIC_BASE_URL
  ) {
    throw new Error("R2 storage is not configured.");
  }
  const base = new URL(R2_PUBLIC_BASE_URL);
  if (
    base.protocol !== "https:" ||
    base.username ||
    base.password ||
    base.pathname !== "/" ||
    base.search ||
    base.hash ||
    R2_MEDIA_BUCKET === R2_PRIVATE_BUCKET
  ) {
    throw new Error("Invalid R2 storage configuration.");
  }
  return {
    client: new S3Client({
      region: "auto",
      endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      forcePathStyle: true,
      credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
      requestChecksumCalculation: "WHEN_REQUIRED",
    }),
    mediaBucket: R2_MEDIA_BUCKET,
    privateBucket: R2_PRIVATE_BUCKET,
    baseUrl: base.origin,
  };
}
