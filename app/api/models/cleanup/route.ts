import { NextResponse } from "next/server";
import { canManageGlobal } from "@/lib/auth";
import { deleteLegacyModels, LlmAccessError } from "@/lib/llm-store";
import { requireUser } from "@/lib/require-user";

export const dynamic = "force-dynamic";

export async function POST() {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  try {
    const removed = await deleteLegacyModels(auth.user.id, canManageGlobal(auth.user));
    return NextResponse.json({ removed });
  } catch (error) {
    if (error instanceof LlmAccessError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Delete failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
