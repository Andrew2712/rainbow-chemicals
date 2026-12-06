import { check } from "./domain.mjs";

export function origin(request, env = process.env) {
  let expected;
  if (env.VERCEL === "1") {
    // Vercel supplies the domain actually used to reach the deployment.
    // Ignore client-supplied forwarded headers and any legacy origin override.
    const host = request.headers.get("host");
    check(
      host && /^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/i.test(host),
      "Request origin denied.",
      403,
    );
    expected = "https://" + host.toLowerCase();
  } else {
    expected = env.APP_ORIGIN || new URL(request.url).origin;
  }
  check(
    request.headers.get("origin") === expected,
    "Request origin denied.",
    403,
  );
  return expected;
}
