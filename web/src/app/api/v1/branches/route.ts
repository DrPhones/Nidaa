import { withApiKey } from "@/server/pos-api-http";
import { listBranchesForKey } from "@/server/pos-api";

/** The branches this API key may use. */
export async function GET(request: Request) {
  return withApiKey(request, ({ pool, principal }) => listBranchesForKey(pool, principal));
}
