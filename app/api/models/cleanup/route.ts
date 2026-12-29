import { NextResponse } from "next/server";
import { z } from "zod";
import { canManageGlobal } from "@/lib/auth";
import { deleteLegacyModels, LlmAccessError } from "@/lib/llm-store";
import { requireUser } from "@/lib/require-user";

export const dynamic = "force-dynamic";

const cleanupSchema = z.object({ providerId: z.string().regex(/^[0-9a-f]{24}$/i) });

export async function POST(request: Request) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  try {
    const { providerId } = cleanupSchema.parse(await request.json());
    const removed = await deleteLegacyModels(auth.user.id, providerId, canManageGlobal(auth.user));
    return NextResponse.json({ removed });
  } catch (error) {
    if (error instanceof LlmAccessError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Delete failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
