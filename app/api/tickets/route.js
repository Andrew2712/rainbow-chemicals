import { identity, failure } from "../../../lib/access.mjs";
import { list } from "../../../lib/list.mjs";
export const dynamic = "force-dynamic";
export async function GET(req) {
  try {
    return Response.json(
      await list(await identity(req), req.nextUrl.searchParams),
    );
  } catch (e) {
    return failure(e);
  }
}
