import { NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { enqueueWork, isWorkerOnline } from "@/lib/work-store";
import { workInputSchema } from "@/lib/work-schema";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  try {
    const body = workInputSchema.parse(await request.json());
    const job = await enqueueWork({ ...body, userId: auth.user.id });
    const workerOnline = await isWorkerOnline();
    return NextResponse.json({
      job,
      workerOnline,
      hint: workerOnline
        ? "Queued"
        : "Queued, but no worker is online. Open another terminal and select the worker role.",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to enqueue";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
