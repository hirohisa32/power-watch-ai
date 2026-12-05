import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { finalizePendingSettlement, settleCompletedRender } from "@/lib/billing/service";
import { apiError } from "@/lib/http";
import { assertSameOrigin } from "@/lib/security";
import { isAdminEmail } from "@/lib/ui/presentation";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await assertSameOrigin(request);
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    if (!isAdminEmail(user.email))
      return NextResponse.json({ error: "管理者権限が必要です" }, { status: 403 });
    const { id } = await params;
    const settlement = new URL(request.url).searchParams.get("target") === "render"
      ? await settleCompletedRender(id)
      : await finalizePendingSettlement(id);
    return NextResponse.json({ id: settlement.id, status: settlement.status });
  } catch (error) {
    return apiError(error, "費用を確定できませんでした。使用量、単価、為替を確認してください");
  }
}
