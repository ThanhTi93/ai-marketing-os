import "server-only";
import dns from "dns";
import https from "https";
import net from "net";
import { ValidationError } from "@/core/errors/app-error";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata",
  "0.0.0.0",
]);

function isPrivateIpv4(ip: string): boolean {
  const octets = ip.split(".").map(Number);
  if (octets.length !== 4 || octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = octets as [number, number, number, number];
  // 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10 (CGNAT), 127.0.0.0/8,
  // 169.254.0.0/16 (link-local / cloud metadata), 172.16.0.0/12, 192.168.0.0/16, 224.0.0.0/4+
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === "::1" || normalized === "::") return true;
  // ULA fc00::/7
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
  // Link-local fe80::/10 & deprecated site-local fec0::/10
  if (
    normalized.startsWith("fe8") ||
    normalized.startsWith("fe9") ||
    normalized.startsWith("fea") ||
    normalized.startsWith("feb") ||
    normalized.startsWith("fec") ||
    normalized.startsWith("fed") ||
    normalized.startsWith("fee") ||
    normalized.startsWith("fef")
  ) {
    return true;
  }
  // Multicast ff00::/8
  if (normalized.startsWith("ff")) return true;
  // NAT64 64:ff9b::/96, 6to4 2002::/16, discard 100::/64
  if (
    normalized.startsWith("64:ff9b:") ||
    normalized.startsWith("2002:") ||
    normalized.startsWith("100::")
  ) {
    return true;
  }
  // IPv4-mapped IPv6 ::ffff:0:0/96
  if (normalized.startsWith("::ffff:")) {
    const mapped = normalized.slice(7);
    if (net.isIPv4(mapped)) {
      return isPrivateIpv4(mapped);
    }
    return true;
  }
  // Deprecated IPv4-compatible IPv6 ::/96 (e.g. ::127.0.0.1 -> ::7f00:1)
  if (normalized.startsWith("::")) {
    return true;
  }
  return false;
}

export function assertSafeOutboundUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ValidationError("URL không hợp lệ.");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ValidationError("Chỉ hỗ trợ giao thức HTTP hoặc HTTPS.");
  }

  if (parsed.username || parsed.password) {
    throw new ValidationError("URL không được chứa thông tin xác thực nhúng.");
  }

  // Strip bracket wrapping and trailing FQDN dots (e.g. "localhost." -> "localhost")
  const hostname = parsed.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");

  if (
    !hostname ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new ValidationError(
      "URL trỏ tới địa chỉ nội bộ bị chặn (SSRF protection).",
    );
  }

  const ipVersion = net.isIP(hostname);
  // Block single-label internal hostnames (e.g. Docker/K8s service names like 'postgres', 'n8n', 'web')
  if (ipVersion === 0 && !hostname.includes(".")) {
    throw new ValidationError(
      "URL trỏ tới hostname nội bộ (không có tên miền hợp lệ) bị chặn (SSRF protection).",
    );
  }
  if (ipVersion === 4 && isPrivateIpv4(hostname)) {
    throw new ValidationError("Địa chỉ IPv4 nội bộ bị chặn (SSRF protection).");
  }
  if (ipVersion === 6 && isPrivateIpv6(hostname)) {
    throw new ValidationError("Địa chỉ IPv6 nội bộ bị chặn (SSRF protection).");
  }

  return parsed;
}

export function isPrivateIp(ip: string): boolean {
  const ipVersion = net.isIP(ip);
  if (ipVersion === 4) return isPrivateIpv4(ip);
  if (ipVersion === 6) return isPrivateIpv6(ip);
  return true;
}

export interface SafeDnsResolution {
  url: URL;
  address: string;
  family: 4 | 6;
}

/**
 * Resolves all DNS A/AAAA records for an outbound HTTPS/HTTP URL and rejects if ANY
 * resolved address points to a private, loopback, link-local, or cloud-metadata IP.
 */
export async function assertSafeOutboundUrlWithDns(
  rawUrl: string,
): Promise<SafeDnsResolution> {
  const parsed = assertSafeOutboundUrl(rawUrl);
  const hostname = parsed.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");

  const ipVersion = net.isIP(hostname);
  if (ipVersion === 4 || ipVersion === 6) {
    if (isPrivateIp(hostname)) {
      throw new ValidationError("Địa chỉ IP nội bộ bị chặn (SSRF protection).");
    }
    return { url: parsed, address: hostname, family: ipVersion };
  }

  let records: dns.LookupAddress[];
  try {
    records = await dns.promises.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new ValidationError(
      `Không thể phân giải tên miền '${hostname}' cho kết nối ra ngoài.`,
    );
  }

  if (!records || records.length === 0) {
    throw new ValidationError(
      `Tên miền '${hostname}' không có bản ghi DNS hợp lệ.`,
    );
  }

  for (const record of records) {
    if (isPrivateIp(record.address)) {
      throw new ValidationError(
        "Tên miền phân giải tới địa chỉ IP nội bộ bị chặn (DNS SSRF protection).",
      );
    }
  }

  const chosen = records.find((r) => r.family === 4) ?? records[0]!;
  return {
    url: parsed,
    address: chosen.address,
    family: chosen.family === 6 ? 6 : 4,
  };
}

export interface SafeHttpsResponse {
  status: number;
  ok: boolean;
  text: string;
}

const MAX_OUTBOUND_RESPONSE_BYTES = 64 * 1024; // 64 KB cap against OOM

/**
 * Executes an HTTPS request with DNS-pinned socket connection (prevents DNS rebinding TOCTOU),
 * no redirects (3xx treated as error), timeout enforcement, and bounded response reading.
 */
export async function safeHttpsRequest(
  rawUrl: string,
  options: {
    method: "GET" | "POST" | "PATCH";
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
    maxResponseBytes?: number;
  },
): Promise<SafeHttpsResponse> {
  const resolved = await assertSafeOutboundUrlWithDns(rawUrl);
  if (resolved.url.protocol !== "https:") {
    throw new ValidationError("Kết nối ra ngoài bắt buộc sử dụng HTTPS.");
  }

  const timeoutMs = options.timeoutMs ?? 15_000;
  const maxBytes = options.maxResponseBytes ?? MAX_OUTBOUND_RESPONSE_BYTES;
  const hostname = resolved.url.hostname.replace(/^\[|\]$/g, "");

  return new Promise<SafeHttpsResponse>((resolve, reject) => {
    let settled = false;
    const finish = (err: Error | null, res?: SafeHttpsResponse) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(res!);
    };

    const req = https.request(
      {
        protocol: "https:",
        hostname,
        port: resolved.url.port ? Number(resolved.url.port) : 443,
        path: `${resolved.url.pathname}${resolved.url.search}`,
        method: options.method,
        headers: options.headers,
        servername: net.isIP(hostname) ? undefined : hostname,
        lookup: (_host, opts, callback) => {
          if (typeof opts === "object" && opts !== null && opts.all) {
            (
              callback as unknown as (
                err: NodeJS.ErrnoException | null,
                addresses: Array<{ address: string; family: number }>,
              ) => void
            )(null, [{ address: resolved.address, family: resolved.family }]);
            return;
          }
          callback(null, resolved.address, resolved.family);
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          finish(
            new ValidationError(
              `Endpoint chuyển hướng HTTP ${status} bị chặn để chống SSRF redirect bypass.`,
            ),
          );
          return;
        }

        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (chunk: Buffer) => {
          if (total < maxBytes) {
            const remaining = maxBytes - total;
            chunks.push(
              chunk.length <= remaining ? chunk : chunk.subarray(0, remaining),
            );
            total += Math.min(chunk.length, remaining);
          }
        });
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          finish(null, {
            status,
            ok: status >= 200 && status < 300,
            text,
          });
        });
        res.on("error", (err) => finish(err));
      },
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Yêu cầu HTTPS quá thời gian chờ (${timeoutMs}ms).`));
    });
    req.on("error", (err) => finish(err));

    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}
