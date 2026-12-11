export type IntegrationMode = 'sandbox' | 'live';
export interface ServerOptions {
  baseUrl: string;
  appId: string;
  secret: string;
  mode?: IntegrationMode;
  allowInsecureLocalhost?: boolean;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  fetch?: typeof globalThis.fetch;
}
export class SmartbookError extends Error {
  code: string;
  status: number;
  retryable: boolean;
  requestId?: string;
  retryAfterMs?: number;
  toJSON(): Record<string, unknown>;
}
export interface AuthorizationOptions {
  portalUrl: string;
  appId: string;
  redirectUri: string;
  mode?: IntegrationMode;
  allowInsecureLocalhost?: boolean;
}
export function createAuthorizationRequest(
  options: AuthorizationOptions
): Promise<{ url: string; state: string; verifier: string; expiresIn: number }>;
