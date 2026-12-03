import { getCurrentUser } from "@/lib/auth";
import { readIllustrationStylePreview } from "@/lib/image/style-reference";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ filename: string }> },
) {
  if (!(await getCurrentUser())) return new Response(null, { status: 401 });
  const { filename } = await params;
  const image = await readIllustrationStylePreview(filename);
  if (!image) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(image), {
    headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=300" },
  });
}
