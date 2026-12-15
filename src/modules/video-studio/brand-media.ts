import "server-only";
import fs from "fs/promises";
import path from "path";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { decryptSecret } from "@/core/security/encryption";
import { assertSafeOutboundUrlWithDns } from "@/core/security/ssrf";
import { getDb } from "@/database";
import { brands, platformIntegrations } from "@/database/schema";
import { getEnv } from "@/lib/env";

const VIDEO_W = 1080;
const VIDEO_H = 1920;
const CACHE_TTL_MS = 15 * 60 * 1000;

interface CachedPhotos {
  expiresAt: number;
  photos: Buffer[];
  sources: string[];
}

interface CachedPhotoUrls {
  expiresAt: number;
  urls: string[];
  sources: string[];
}

const photoCache = new Map<string, CachedPhotos>();
const photoUrlCache = new Map<string, CachedPhotoUrls>();

const IGNORED_IMAGE_PATTERNS =
  /(favicon|logo|icon|sprite|avatar|emoji|badge|spinner|loader|pixel|tracking|blank|placeholder|1x1|gravatar|wp-emoji|data:image)/i;

const IGNORED_EXTENSIONS = /\.(svg|ico|gif)(\?|$)/i;

/**
 * Extracts clean, absolute, high-value photo URLs from an HTML page
 * (og:image, twitter:image, and real <img> tags), filtering out icons, logos, SVGs, and pixels.
 */
export function extractImageUrlsFromHtml(
  html: string,
  baseUrl: string,
): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();

  const pushCandidate = (raw: string | undefined) => {
    if (!raw) return;
    const cleaned = raw.trim().replace(/&amp;/g, "&");
    if (!cleaned || cleaned.startsWith("data:") || cleaned.startsWith("javascript:")) {
      return;
    }
    try {
      const abs = new URL(cleaned, baseUrl).toString();
      if (!abs.startsWith("http://") && !abs.startsWith("https://")) return;
      if (IGNORED_EXTENSIONS.test(abs)) return;
      if (IGNORED_IMAGE_PATTERNS.test(abs)) return;
      if (seen.has(abs)) return;
      seen.add(abs);
      candidates.push(abs);
    } catch {
      // ignore invalid URLs
    }
  };

  // 1. Prioritize Open Graph & Twitter card hero images
  const metaRegex =
    /<meta[^>]+(?:property|name)=["'](?:og:image|og:image:secure_url|twitter:image)["'][^>]+content=["']([^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = metaRegex.exec(html)) !== null) {
    pushCandidate(m[1]);
  }
  const metaRevRegex =
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|og:image:secure_url|twitter:image)["']/gi;
  while ((m = metaRevRegex.exec(html)) !== null) {
    pushCandidate(m[1]);
  }

  // 2. Extract <img> src / data-src / data-lazy-src
  const imgRegex =
    /<img[^>]+(?:data-lazy-src|data-src|src)=["']([^"']+)["'][^>]*>/gi;
  while ((m = imgRegex.exec(html)) !== null) {
    pushCandidate(m[1]);
  }

  // 3. Extract largest URL from srcset attributes
  const srcsetRegex = /srcset=["']([^"']+)["']/gi;
  while ((m = srcsetRegex.exec(html)) !== null) {
    const entries = (m[1] ?? "")
      .split(",")
      .map((part) => part.trim().split(/\s+/)[0])
      .filter(Boolean);
    if (entries.length > 0) {
      pushCandidate(entries[entries.length - 1]);
    }
  }

  return candidates.slice(0, 24);
}

/**
 * Extracts up to 2 internal sub-page links from the same origin (e.g. courses, services, gallery)
 * to harvest additional authentic business photos when the homepage alone has few images.
 */
function extractInternalSubpages(html: string, baseUrl: string): string[] {
  try {
    const base = new URL(baseUrl);
    const links: string[] = [];
    const seen = new Set<string>([base.pathname]);
    const hrefRegex = /<a[^>]+href=["']([^"'#]+)["']/gi;
    let m: RegExpExecArray | null;
    while ((m = hrefRegex.exec(html)) !== null) {
      const raw = m[1]?.trim();
      if (!raw) continue;
      try {
        const u = new URL(raw, baseUrl);
        if (u.origin !== base.origin) continue;
        if (seen.has(u.pathname)) continue;
        if (/\.(pdf|zip|jpg|png|css|js|xml)$/i.test(u.pathname)) continue;
        if (/(login|register|cart|checkout|privacy|terms)/i.test(u.pathname)) continue;
        seen.add(u.pathname);
        links.push(u.toString());
        if (links.length >= 2) break;
      } catch {
        // ignore
      }
    }
    return links;
  } catch {
    return [];
  }
}

async function downloadAndValidatePhoto(url: string): Promise<Buffer | null> {
  try {
    await assertSafeOutboundUrlWithDns(url);
    const res = await fetch(url, {
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; AIMarketingOS/1.0)",
        Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.startsWith("image/") || contentType.includes("svg")) {
      return null;
    }
    const arrBuf = await res.arrayBuffer();
    if (arrBuf.byteLength < 6_000 || arrBuf.byteLength > 8 * 1024 * 1024) {
      return null;
    }
    const rawBuf = Buffer.from(arrBuf);
    const meta = await sharp(rawBuf).metadata();
    if (!meta.width || !meta.height) return null;
    // Skip tiny icons, banners, or ultra-thin strips
    if (meta.width < 300 || meta.height < 200) return null;
    const aspect = meta.width / meta.height;
    if (aspect > 4.5 || aspect < 0.25) return null;

    return await sharp(rawBuf)
      .resize(VIDEO_W, VIDEO_H, { fit: "cover", position: "attention" })
      .png()
      .toBuffer();
  } catch {
    return null;
  }
}

async function fetchFacebookPagePhotoUrls(
  workspaceId: string,
): Promise<string[]> {
  try {
    const db = getDb();
    const accounts = await db
      .select()
      .from(platformIntegrations)
      .where(
        and(
          eq(platformIntegrations.workspaceId, workspaceId),
          eq(platformIntegrations.platform, "facebook"),
          eq(platformIntegrations.status, "active"),
          eq(platformIntegrations.mode, "live"),
        ),
      )
      .limit(2);

    if (accounts.length === 0) return [];
    const env = getEnv();
    const urls: string[] = [];

    for (const acc of accounts) {
      if (!acc.encryptedCredentials || !acc.accountIdentifier) continue;
      try {
        const decrypted = decryptSecret(
          acc.encryptedCredentials,
          env.ENCRYPTION_MASTER_KEY,
        );
        const creds = JSON.parse(decrypted) as {
          accessToken?: string;
          pageAccessToken?: string;
        };
        const token = creds.pageAccessToken || creds.accessToken;
        if (!token) continue;
        const graphUrl = `https://graph.facebook.com/v21.0/${encodeURIComponent(acc.accountIdentifier)}/photos?type=uploaded&fields=images&limit=8&access_token=${encodeURIComponent(token)}`;
        const res = await fetch(graphUrl, { signal: AbortSignal.timeout(6000) });
        if (!res.ok) continue;
        const json = (await res.json()) as {
          data?: Array<{ images?: Array<{ source?: string; width?: number }> }>;
        };
        for (const item of json.data ?? []) {
          const largest = item.images?.[0]?.source;
          if (largest) urls.push(largest);
        }
      } catch {
        // Non-fatal: continue to website fallback
      }
    }
    return urls;
  } catch {
    return [];
  }
}

async function fetchWebsitePhotoUrls(websiteUrl: string): Promise<string[]> {
  const allUrls: string[] = [];
  try {
    await assertSafeOutboundUrlWithDns(websiteUrl);
    const res = await fetch(websiteUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; AIMarketingOS/1.0)",
        Accept: "text/html,application/xhtml+xml",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const html = await res.text();
    allUrls.push(...extractImageUrlsFromHtml(html, res.url || websiteUrl));

    // If homepage has fewer than 6 photos, scan up to 2 internal subpages
    if (allUrls.length < 6) {
      const subpages = extractInternalSubpages(html, res.url || websiteUrl);
      const subResults = await Promise.all(
        subpages.map(async (subUrl) => {
          try {
            await assertSafeOutboundUrlWithDns(subUrl);
            const r = await fetch(subUrl, {
              headers: {
                "User-Agent": "Mozilla/5.0 (compatible; AIMarketingOS/1.0)",
                Accept: "text/html,application/xhtml+xml",
              },
              redirect: "follow",
              signal: AbortSignal.timeout(6000),
            });
            if (!r.ok) return [];
            const subHtml = await r.text();
            return extractImageUrlsFromHtml(subHtml, r.url || subUrl);
          } catch {
            return [];
          }
        }),
      );
      for (const list of subResults) {
        allUrls.push(...list);
      }
    }
  } catch {
    // Non-fatal
  }
  return Array.from(new Set(allUrls)).slice(0, 20);
}

async function loadLocalBrandPhotos(
  workspaceId: string,
  maxPhotos: number,
): Promise<Buffer[]> {
  const safeWs = workspaceId.replace(/[^a-zA-Z0-9_-]/g, "");
  const mediaDir = path.join(process.cwd(), "storage", "brand-media", safeWs);
  try {
    const entries = await fs.readdir(mediaDir);
    const imageFiles = entries
      .filter((f) => /\.(jpg|jpeg|png|webp)$/i.test(f))
      .slice(0, maxPhotos);
    const buffers: Buffer[] = [];
    for (const file of imageFiles) {
      try {
        const raw = await fs.readFile(path.join(mediaDir, file));
        const resized = await sharp(raw)
          .resize(VIDEO_W, VIDEO_H, { fit: "cover", position: "attention" })
          .png()
          .toBuffer();
        buffers.push(resized);
      } catch {
        // skip unreadable image
      }
    }
    return buffers;
  } catch {
    return [];
  }
}

/**
 * Automatically harvests real brand photos from:
 * 1. Workspace local brand-media folder (storage/brand-media/<workspaceId>/)
 * 2. Connected Facebook Page uploaded photos (via Meta Graph API)
 * 3. Brand's official Website homepage + internal pages (brands.websiteUrl)
 *
 * Results are cached per workspace for 15 minutes for fast repeated renders.
 */
export async function collectWorkspaceRealPhotos(
  workspaceId: string,
  maxPhotos = 6,
): Promise<{ photos: Buffer[]; sources: string[] }> {
  if (process.env.NODE_ENV === "test") {
    return { photos: [], sources: [] };
  }

  const cached = photoCache.get(workspaceId);
  if (cached && cached.expiresAt > Date.now() && cached.photos.length > 0) {
    return {
      photos: cached.photos.slice(0, maxPhotos),
      sources: cached.sources,
    };
  }

  const photos: Buffer[] = [];
  const sources: string[] = [];

  // 1. Local brand-media uploads (if any)
  const localPhotos = await loadLocalBrandPhotos(workspaceId, maxPhotos);
  if (localPhotos.length > 0) {
    photos.push(...localPhotos);
    sources.push("local-brand-media");
  }

  // 2. Connected Facebook Page photos + Website photos
  if (photos.length < maxPhotos) {
    const candidateUrls: string[] = [];

    const fbUrls = await fetchFacebookPagePhotoUrls(workspaceId);
    if (fbUrls.length > 0) {
      candidateUrls.push(...fbUrls);
      sources.push("facebook-page");
    }

    try {
      const db = getDb();
      const [brand] = await db
        .select({ websiteUrl: brands.websiteUrl })
        .from(brands)
        .where(eq(brands.workspaceId, workspaceId))
        .limit(1);
      if (brand?.websiteUrl && brand.websiteUrl.trim()) {
        const webUrls = await fetchWebsitePhotoUrls(brand.websiteUrl.trim());
        if (webUrls.length > 0) {
          candidateUrls.push(...webUrls);
          sources.push(brand.websiteUrl.trim());
        }
      }
    } catch {
      // Non-fatal
    }

    // Download & validate candidates in small parallel batches until we have enough real photos
    const uniqueUrls = Array.from(new Set(candidateUrls)).slice(0, 16);
    for (let i = 0; i < uniqueUrls.length && photos.length < maxPhotos; i += 4) {
      const batch = uniqueUrls.slice(i, i + 4);
      const results = await Promise.all(
        batch.map((u) => downloadAndValidatePhoto(u)),
      );
      for (const buf of results) {
        if (buf && photos.length < maxPhotos) {
          photos.push(buf);
        }
      }
    }
  }

  if (photos.length > 0) {
    photoCache.set(workspaceId, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      photos,
      sources,
    });
  }

  return { photos, sources };
}

/**
 * Lightweight URL-only harvester (cached 15m) for displaying authentic business photos
 * inside Facebook Feed and Website Article previews in Content Studio without downloading buffers.
 */
export async function collectWorkspaceRealPhotoUrls(
  workspaceId: string,
  maxUrls = 6,
): Promise<{ urls: string[]; sources: string[] }> {
  if (process.env.NODE_ENV === "test") {
    return { urls: [], sources: [] };
  }

  const cached = photoUrlCache.get(workspaceId);
  if (cached && cached.expiresAt > Date.now() && cached.urls.length > 0) {
    return {
      urls: cached.urls.slice(0, maxUrls),
      sources: cached.sources,
    };
  }

  const candidateUrls: string[] = [];
  const sources: string[] = [];

  const fbUrls = await fetchFacebookPagePhotoUrls(workspaceId);
  if (fbUrls.length > 0) {
    candidateUrls.push(...fbUrls);
    sources.push("facebook-page");
  }

  try {
    const db = getDb();
    const [brand] = await db
      .select({ websiteUrl: brands.websiteUrl })
      .from(brands)
      .where(eq(brands.workspaceId, workspaceId))
      .limit(1);
    if (brand?.websiteUrl && brand.websiteUrl.trim()) {
      const webUrls = await fetchWebsitePhotoUrls(brand.websiteUrl.trim());
      if (webUrls.length > 0) {
        candidateUrls.push(...webUrls);
        sources.push(brand.websiteUrl.trim());
      }
    }
  } catch {
    // Non-fatal
  }

  const unique = Array.from(new Set(candidateUrls)).slice(0, Math.max(maxUrls, 10));
  if (unique.length > 0) {
    photoUrlCache.set(workspaceId, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      urls: unique,
      sources,
    });
  }

  return { urls: unique.slice(0, maxUrls), sources };
}
