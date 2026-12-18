import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { LIMITS, type Reply, type VerifierService } from "./service.js";

/** HTTP routes of docs/verifier-api.md §3. Error bodies are `{ error: { code, message } }`. */
export function createApp(service: VerifierService) {
  const app = new Hono();
  const send = (c: { json: (b: unknown, s: ContentfulStatusCode) => Response }, r: Reply) =>
    c.json(r.body, r.status as ContentfulStatusCode);

  const readJson = async (req: Request): Promise<unknown> => {
    const text = await req.text();
    if (text.length > LIMITS.maxBodyBytes) throw Object.assign(new Error("too large"), { status: 413 });
    return JSON.parse(text);
  };

  app.onError((e, c) => {
    const status = (e as { status?: number }).status;
    if (status === 413) return c.json({ error: { code: "invalid_request", message: "body over 2 MB" } }, 413);
    if (e instanceof SyntaxError) return c.json({ error: { code: "invalid_request", message: "body is not JSON" } }, 400);
    console.error(`[verifier] internal error: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    return c.json({ error: { code: "internal", message: "internal error" } }, 500);
  });

  app.get("/v1/health", c => send(c, service.health()));
  app.post("/v1/verify", async c => send(c, await service.requestVerification(await readJson(c.req.raw))));
  app.post("/v1/verify/:id/payment", async c =>
    send(c, await service.submitPayment(c.req.param("id"), await readJson(c.req.raw))),
  );
  app.get("/v1/verify/:id", c => send(c, service.getRequest(c.req.param("id"))));
  app.get("/v1/sources/:hash", c => send(c, service.getSources(c.req.param("hash"))));
  return app;
}
