import { invite, redeem } from "../../../lib/invites.mjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  cookieName,
  identity,
  signIn,
  logout,
  origin,
  failure,
} from "../../../lib/access.mjs";
import { act, workspace, detail } from "../../../lib/operations.mjs";
import { check } from "../../../lib/domain.mjs";
export const dynamic = "force-dynamic";
export async function GET(req) {
  try {
    const user = await identity(req);
    const id = req.nextUrl.searchParams.get("ticket");
    return Response.json(
      id ? await detail(user, z.uuid().parse(id)) : await workspace(user),
    );
  } catch (e) {
    return failure(e);
  }
}
export async function POST(req) {
  try {
    const requestOrigin = origin(req);
    check(
      Number(req.headers.get("content-length") || 0) <= 256000,
      "Form is too large.",
      413,
    );
    const raw = await req.text();
    check(raw.length <= 256000, "Form is too large.", 413);
    const b = JSON.parse(raw);
    if (b.action === "redeem") {
      await redeem(b.payload);
      return Response.json({ ok: true });
    }
    if (b.action === "login") {
      const token = await signIn(
        z.email().max(254).parse(b.email),
        z.string().min(1).max(128).parse(b.password),
      );
      const res = NextResponse.json({ ok: true });
      res.cookies.set(cookieName, token, {
        httpOnly: true,
        secure: requestOrigin.startsWith("https://"),
        sameSite: "lax",
        path: "/",
        maxAge: 86400,
      });
      return res;
    }
    const user = await identity(req);
    if (b.action === "invite")
      return Response.json(await invite(user, b.payload, requestOrigin));
    if (b.action === "logout") {
      await logout(req);
      const res = NextResponse.json({ ok: true });
      res.cookies.delete(cookieName);
      return res;
    }
    const result = await act(
      user,
      z.string().max(40).parse(b.action),
      b.payload ?? {},
      b.ticket,
      b.revision,
    );
    return Response.json(result ?? { ok: true });
  } catch (e) {
    return failure(e);
  }
}
