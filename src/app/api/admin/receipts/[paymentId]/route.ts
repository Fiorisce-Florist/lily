import { GetObjectCommand } from "@aws-sdk/client-s3";
import { requireAdmin } from "@/server/auth";
import { prisma } from "@/lib/prisma";
import { uuid, AppError } from "@/lib/contracts";
import { httpError } from "@/server/http";
import { r2Config } from "@/server/media/r2";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ paymentId: string }> }
) {
  try {
    await requireAdmin();
    const id = uuid.parse((await params).paymentId);
    const payment = await prisma.payment.findUnique({
      where: { id },
      select: { receiptUrl: true },
    });
    if (payment?.receiptUrl !== `/api/admin/receipts/${id}`)
      throw new AppError("NOT_FOUND", "Receipt not found.", 404);
    const { client, privateBucket } = r2Config();
    const object = await client.send(
      new GetObjectCommand({ Bucket: privateBucket, Key: `receipts/${id}` })
    );
    if (!object.Body) throw new AppError("NOT_FOUND", "Receipt not found.", 404);
    const extensions: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "image/svg+xml": "svg",
      "application/pdf": "pdf",
    };
    return new Response(object.Body.transformToWebStream(), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="receipt.${extensions[object.ContentType ?? ""] ?? "bin"}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return httpError(error);
  }
}
