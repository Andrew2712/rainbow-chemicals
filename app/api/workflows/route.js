import { z } from "zod";
import {
  identity,
  origin,
  permit,
  rateLimit,
  failure,
} from "../../../lib/access.mjs";
import { check } from "../../../lib/domain.mjs";
import {
  startWorkflowImport,
  workflowAdmin,
} from "../../../lib/workflow-admin.mjs";
import { maxWorkbookBytes } from "../../../lib/workflow-parser.mjs";
export const dynamic = "force-dynamic";

async function body(req, limit) {
  check(
    Number(req.headers.get("content-length") || 0) <= limit,
    "Request exceeds the upload limit.",
    413,
  );
  const reader = req.body?.getReader();
  check(reader, "Request body required.");
  let size = 0;
  const chunks = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      check(false, "Request exceeds the upload limit.", 413);
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}
export async function GET(req) {
  try {
    const user = await identity(req);
    return Response.json(await workflowAdmin(user, "list"), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return failure(error);
  }
}
export async function POST(req) {
  try {
    origin(req);
    const user = await identity(req);
    await permit(user, "admin");
    if (req.nextUrl.searchParams.has("file")) {
      await rateLimit("workflow-import:" + user.id, 12, 900);
      const file = z
        .string()
        .trim()
        .min(1)
        .max(255)
        .parse(req.nextUrl.searchParams.get("file"));
      check(
        /\.xlsx$/i.test(file),
        "Choose an .xlsx workbook. Macro-enabled .xlsm files are not supported.",
      );
      return Response.json(
        await startWorkflowImport(
          user,
          file,
          await body(req, maxWorkbookBytes),
        ),
      );
    }
    let input;
    try {
      input = JSON.parse((await body(req, 3 * 1024 * 1024)).toString("utf8"));
    } catch (error) {
      if (error instanceof SyntaxError) check(false, "Invalid JSON request.");
      throw error;
    }
    const request = z
      .object({
        action: z.string().max(30),
        input: z.record(z.string(), z.unknown()).default({}),
      })
      .strict()
      .parse(input);
    return Response.json(
      await workflowAdmin(user, request.action, request.input),
    );
  } catch (error) {
    return failure(error);
  }
}
