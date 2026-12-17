// Temporary operator endpoint. Deploy with verify_jwt=false; the independent
// high-entropy batch key is verified by the service-role-only allowlist RPC.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const pathPattern = /^draft-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-0[1-8]\.(jpg|jpeg|png|webp)$/;
const result = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });

async function readBody(request: Request): Promise<unknown> {
  const max = 4096;
  if (Number(request.headers.get("content-length") || "0") > max || !request.body) {
    throw new Error("limits");
  }
  const reader = request.body.getReader();
  const buffer = new Uint8Array(max);
  let position = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (position + value.byteLength > max) {
        await reader.cancel();
        throw new Error("limits");
      }
      buffer.set(value, position);
      position += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, position)));
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return result(405, { error: "Método no permitido" });
  const batchKey = request.headers.get("x-ap-import-token");
  if (!batchKey || !/^[0-9a-f]{64}$/.test(batchKey)) return result(403, { error: "No autorizado" });
  if (!(request.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) {
    return result(415, { error: "Envía JSON" });
  }
  let body: unknown;
  try { body = await readBody(request); } catch {
    return result(400, { error: "Lote inválido" });
  }
  const paths = (body as { paths?: unknown } | null)?.paths;
  if (!Array.isArray(paths) || paths.length < 1 || paths.length > 16 ||
      !paths.every((p) => typeof p === "string" && pathPattern.test(p)) ||
      new Set(paths).size !== paths.length) {
    return result(400, { error: "Lote de rutas inválido" });
  }
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return result(503, { error: "Firmador no disponible" });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(batchKey));
  const digestHex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  try {
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await client.rpc("ap_catalog_import_approved", {
      p_digest: digestHex,
      p_paths: paths,
    });
    if (error?.code === "42501") return result(403, { error: "No autorizado" });
    if (error || !Array.isArray(data)) return result(503, { error: "Firmador no disponible" });
    const approved = new Map<string, boolean>();
    for (const item of data) {
      if (paths.includes(item?.path) && typeof item.exists === "boolean") {
        approved.set(item.path, item.exists);
      }
    }
    const bucket = client.storage.from("catalogo_borradores");
    const uploads = [];
    for (const path of paths as string[]) {
      if (!approved.has(path)) continue;
      if (approved.get(path)) {
        uploads.push({ path, status: "exists" });
        continue;
      }
      const signed = await bucket.createSignedUploadUrl(path, { upsert: false });
      if (signed.error || !signed.data?.signedUrl) {
        uploads.push({ path, status: "sign_error" });
      } else {
        uploads.push({ path, status: "ready", signed_url: signed.data.signedUrl });
      }
    }
    return result(200, { uploads });
  } catch {
    return result(503, { error: "Firmador no disponible" });
  }
});
