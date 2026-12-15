export type IntegrationPlatform =
  | "facebook"
  | "tiktok"
  | "website_cms"
  | "ga4"
  | "gsc";

export type PublishablePlatform = "facebook" | "tiktok" | "website_cms";

export type IntegrationMode = "mock_sandbox" | "live";

export type IntegrationHealthStatus =
  | "healthy"
  | "degraded"
  | "expired"
  | "disconnected"
  | "mock_sandbox";

export interface DecryptedIntegrationCredentials {
  accessToken?: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
  username?: string;
  appPassword?: string;
}

export interface AdapterConfig {
  integrationId: string;
  platform: IntegrationPlatform;
  mode: IntegrationMode;
  accountIdentifier: string;
  endpointUrl: string | null;
  credentials: DecryptedIntegrationCredentials;
  tokenExpiresAt: Date | null;
}

export interface PublishContentPayload {
  contentItemId: string;
  approvedVersion: number;
  title: string;
  hook: string;
  body: string;
  cta: string;
  hashtags: readonly string[];
  seoMeta?: {
    primaryKeyword?: string;
    metaTitle?: string;
    metaDescription?: string;
    slug?: string;
    category?: string;
    cmsUpdateTarget?: {
      integrationId: string;
      collection: string;
      action?: "create" | "update";
      targetId?: string | number;
      slug?: string;
      siteName?: string;
      proposedData?: Record<string, unknown>;
    };
  };
  mediaUrl?: string | null;
  extraCmsFields?: Record<string, unknown>;
}

export interface PublishExecutionResult {
  ok: boolean;
  executionMode: IntegrationMode;
  httpStatus?: number;
  externalPostId?: string;
  externalPostUrl?: string;
  errorMessage?: string;
  summary: Record<string, unknown>;
}

export interface IntegrationHealthResult {
  healthStatus: IntegrationHealthStatus;
  httpStatus?: number;
  message: string;
  checkedAt: Date;
}

export interface PlatformAdapter {
  readonly platform: IntegrationPlatform;
  checkHealth(config: AdapterConfig): Promise<IntegrationHealthResult>;
  publish?(
    config: AdapterConfig,
    payload: PublishContentPayload,
  ): Promise<PublishExecutionResult>;
}
