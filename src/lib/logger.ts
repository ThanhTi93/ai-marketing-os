type LogLevel = "debug" | "info" | "warn" | "error";

const LOG_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_PATTERN =
  /(pass(word)?|secret|token|authorization|cookie|api[-_]?key|private[-_]?key|credential|master[-_]?key)/i;

// Non-sensitive audit identifiers exempted from key-name redaction
const SAFE_KEY_ALLOWLIST = new Set([
  "tokenPrefix",
  "token_prefix",
  "webhookSecretHint",
]);

const REDACTED = "[REDACTED]";

export function scrubSensitiveString(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${REDACTED}`)
    .replace(/Basic\s+[A-Za-z0-9+/=]+/gi, `Basic ${REDACTED}`)
    .replace(/(access_token|refresh_token|api_key)=([^&\s"'<>]+)/gi, `$1=${REDACTED}`)
    .replace(/amos_(?:sk|whsec)_[0-9a-fA-F]{16,}/g, REDACTED)
    .replace(/\bEAA[A-Za-z0-9]{16,}\b/g, REDACTED)
    .replace(/\bya29\.[A-Za-z0-9._-]{16,}\b/g, REDACTED)
    .replace(/\bsk-ant-[A-Za-z0-9_-]{12,}\b/g, REDACTED)
    .replace(/\bsk-(?:proj-|live-)?[A-Za-z0-9_-]{16,}\b/g, REDACTED)
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, REDACTED)
    .replace(/(postgres(?:ql)?:\/\/[^:\s/]+:)([^@\s/]+)(@)/gi, `$1${REDACTED}$3`);
}

export function scrubExactSecrets(
  input: string,
  secrets: Array<string | null | undefined>,
): string {
  let out = scrubSensitiveString(input);
  for (const raw of secrets) {
    const secret = raw?.trim();
    if (secret && secret.length >= 4) {
      out = out.split(secret).join(REDACTED);
    }
  }
  return out;
}

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 8) {
    return "[MAX_DEPTH]";
  }
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === "string") {
    return scrubSensitiveString(value);
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: scrubSensitiveString(value.message),
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (!SAFE_KEY_ALLOWLIST.has(k) && SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = REDACTED;
      } else {
        out[k] = redactSensitiveData(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

function getConfiguredLevel(): LogLevel {
  const level = process.env.LOG_LEVEL;
  if (level === "debug" || level === "info" || level === "warn" || level === "error") {
    return level;
  }
  return "info";
}

function emit(
  level: LogLevel,
  message: string,
  context?: Record<string, unknown>,
): void {
  if (LOG_PRIORITY[level] < LOG_PRIORITY[getConfiguredLevel()]) {
    return;
  }

  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message: scrubSensitiveString(message),
    ...(context ? { context: redactSensitiveData(context) } : {}),
  };

  const serialized = JSON.stringify(entry);
  if (level === "error") {
    console.error(serialized);
  } else if (level === "warn") {
    console.warn(serialized);
  } else {
    process.stdout.write(`${serialized}\n`);
  }
}

export const logger = {
  debug: (message: string, context?: Record<string, unknown>) =>
    emit("debug", message, context),
  info: (message: string, context?: Record<string, unknown>) =>
    emit("info", message, context),
  warn: (message: string, context?: Record<string, unknown>) =>
    emit("warn", message, context),
  error: (message: string, context?: Record<string, unknown>) =>
    emit("error", message, context),
};
