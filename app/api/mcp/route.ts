import { createMcpHandler, originValidationResponse } from "@modelcontextprotocol/server";
import { appOrigin } from "@/lib/auth";
import { createJojoMcpServer } from "@/lib/mcp-server";
import { userIdFromBearer } from "@/lib/token-store";

export const dynamic = "force-dynamic";

/** MCP endpoint for AI clients. Signs in with a personal access token, never the session cookie. */
async function handle(request: Request): Promise<Response> {
  const rejected = originValidationResponse(request, [new URL(appOrigin(request)).hostname]);
  if (rejected) return rejected;

  const userId = await userIdFromBearer(request.headers.get("authorization"));
  if (!userId) {
    return Response.json(
      { error: "Missing or invalid access token. Create one in JoJobuddy Settings." },
      { status: 401, headers: { "WWW-Authenticate": 'Bearer error="invalid_token"' } },
    );
  }
  // Stateless: one handler per request, bound to the token's owner.
  return createMcpHandler(() => createJojoMcpServer(userId)).fetch(request);
}

export { handle as GET, handle as POST, handle as DELETE };
