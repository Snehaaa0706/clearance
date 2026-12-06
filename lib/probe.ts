import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { ProbeResult } from "./verify";

/**
 * The part of the setup an agent can safely try on any provider: ask its servers
 * what they support. Read-only. We never call a registration endpoint, because
 * that would create a client in someone's name.
 */

const PATHS = ["/.well-known/oauth-authorization-server", "/.well-known/openid-configuration"];
const TIMEOUT = 5000;
const MAX_BYTES = 200_000;

export function isPrivateAddress(ip: string) {
  const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  if (isIP(v4) === 4) {
    const [a, b] = v4.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    );
  }
  const x = ip.toLowerCase();
  return x === "::" || x === "::1" || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || x.startsWith("::ffff:");
}

/** Accepts a host or URL from the model and returns a bare public hostname, or null. */
export function cleanHost(input: string): string | null {
  try {
    const u = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    const h = u.hostname.toLowerCase();
    if (u.port || u.username || isIP(h.replace(/^\[|\]$/g, ""))) return null;
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(h)) return null;
    if (/(^|\.)(localhost|local|internal|lan|home|corp)$/.test(h)) return null;
    return h;
  } catch {
    return null;
  }
}

async function readCapped(res: Response) {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new Error("too large");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function probeOne(host: string, path: string): Promise<ProbeResult> {
  const url = `https://${host}${path}`;
  try {
    // redirect: "manual" so a public host cannot bounce us to a private one.
    const res = await fetch(url, {
      redirect: "manual",
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (!res.ok) {
      await res.body?.cancel();
      return { url, ok: false, status: res.status };
    }
    const j = JSON.parse(await readCapped(res));
    if (typeof j.issuer !== "string" && typeof j.authorization_endpoint !== "string") {
      return { url, ok: false, status: res.status };
    }
    return {
      url,
      ok: true,
      status: res.status,
      issuer: j.issuer,
      registrationEndpoint: typeof j.registration_endpoint === "string" ? j.registration_endpoint : null,
      clientIdMetadata: j.client_id_metadata_document_supported === true,
      scopes: Array.isArray(j.scopes_supported) ? j.scopes_supported.slice(0, 40).map(String) : undefined,
    };
  } catch {
    return { url, ok: false };
  }
}

export async function probeHosts(inputs: string[]): Promise<ProbeResult[]> {
  const hosts = [...new Set(inputs.map(cleanHost).filter((h): h is string => !!h))].slice(0, 8);
  const all = await Promise.all(
    hosts.map(async (host) => {
      try {
        const addresses = await lookup(host, { all: true });
        if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) return [];
      } catch {
        return []; // the host does not exist, which is not worth reporting
      }
      return Promise.all(PATHS.map((p) => probeOne(host, p)));
    }),
  );
  return all.flat();
}

/** The usual places a provider keeps its OAuth metadata. */
export function likelyHosts(domain: string) {
  const d = domain.replace(/^www\./, "");
  return [`mcp.${d}`, d, `auth.${d}`, `accounts.${d}`, `login.${d}`, `api.${d}`];
}
