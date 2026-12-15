import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { getDb } from "@/database";
import { accounts, sessions, users, verifications } from "@/database/schema";
import { getEnv } from "@/lib/env";

function createAuth() {
  const env = getEnv();
  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    trustedOrigins:
      env.NODE_ENV === "production"
        ? [env.BETTER_AUTH_URL]
        : [
            env.BETTER_AUTH_URL,
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            "http://192.168.*.*:3000",
            "http://10.*.*.*:3000",
          ],
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      schema: {
        user: users,
        session: sessions,
        account: accounts,
        verification: verifications,
      },
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      autoSignIn: true,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // refresh daily
      cookieCache: {
        enabled: false,
      },
    },
    advanced: {
      // Enable Secure cookies whenever served over HTTPS (allows local http://localhost Docker testing on Safari/Chrome)
      useSecureCookies: env.BETTER_AUTH_URL.startsWith("https://"),
    },
    plugins: [nextCookies()],
  });
}

type AuthInstance = ReturnType<typeof createAuth>;

const globalForAuth = globalThis as unknown as {
  __amosBetterAuth?: AuthInstance;
};

export function getAuth(): AuthInstance {
  if (!globalForAuth.__amosBetterAuth) {
    globalForAuth.__amosBetterAuth = createAuth();
  }
  return globalForAuth.__amosBetterAuth;
}
