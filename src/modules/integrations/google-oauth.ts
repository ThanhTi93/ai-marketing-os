import crypto from "crypto";

export interface GoogleCredentialPayload {
  accessToken?: string;
  token?: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
}

export interface ParsedServiceAccount {
  clientEmail: string;
  privateKey: string;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

/**
 * Parses a Google Cloud Service Account JSON string (or `{ client_email, private_key }`).
 */
export function parseServiceAccountJson(
  raw: string | undefined | null,
): ParsedServiceAccount | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(trimmed) as {
      type?: string;
      client_email?: string;
      private_key?: string;
    };
    if (
      parsed.type === "service_account" &&
      typeof parsed.client_email === "string" &&
      parsed.client_email.includes("@") &&
      typeof parsed.private_key === "string" &&
      parsed.private_key.includes("BEGIN PRIVATE KEY")
    ) {
      return {
        clientEmail: parsed.client_email.trim(),
        privateKey: parsed.private_key.replace(/\\n/g, "\n"),
      };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Signs an RS256 JWT assertion for Google OAuth2 Service Account exchange.
 */
export function createGoogleServiceAccountJwt(params: {
  clientEmail: string;
  privateKey: string;
  scope: string;
  nowSeconds?: number;
}): string {
  const iat = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  const exp = iat + 3600;
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: params.clientEmail,
      scope: params.scope,
      aud: "https://oauth2.googleapis.com/token",
      exp,
      iat,
    }),
  );
  const signingInput = `${header}.${claim}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(params.privateKey));
  return `${signingInput}.${signature}`;
}

/**
 * Resolves a live Google Bearer access token from any supported credential format:
 * 1. Service Account JSON (permanent, never expires)
 * 2. OAuth 2.0 Refresh Token + Client ID + Client Secret (long-lived)
 * 3. Direct short-lived Access Token (`ya29...`)
 */
export async function resolveGoogleAccessToken(
  creds: GoogleCredentialPayload,
  scope = "https://www.googleapis.com/auth/webmasters.readonly",
): Promise<string | null> {
  const rawToken = creds.accessToken?.trim() || creds.token?.trim() || "";

  // 1. Service Account JSON (permanent)
  const sa = parseServiceAccountJson(rawToken);
  if (sa) {
    const assertion = createGoogleServiceAccountJwt({
      clientEmail: sa.clientEmail,
      privateKey: sa.privateKey,
      scope,
    });
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { access_token?: string };
    return data.access_token?.trim() || null;
  }

  // 2. OAuth 2.0 Refresh Token + Client ID + Client Secret (long-lived)
  if (
    creds.refreshToken?.trim() &&
    creds.clientId?.trim() &&
    creds.clientSecret?.trim()
  ) {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: creds.clientId.trim(),
        client_secret: creds.clientSecret.trim(),
        refresh_token: creds.refreshToken.trim(),
        grant_type: "refresh_token",
      }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { access_token?: string };
    return data.access_token?.trim() || null;
  }

  // 3. Fallback to direct short-lived accessToken
  return rawToken || null;
}
