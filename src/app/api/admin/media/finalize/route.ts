import { requireAdmin } from "@/server/auth";
import { finalizeMediaUpload } from "@/server/media/upload";
import { readBody, httpError } from "@/server/http";

export async function POST(request: Request) {
  try {
    const session = await requireAdmin();
    return Response.json(await finalizeMediaUpload(session.user.id, await readBody(request)));
  } catch (error) {
    return httpError(error);
  }
}
