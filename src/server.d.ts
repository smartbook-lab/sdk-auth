export * from './index.js';
import type { ServerOptions, IntegrationMode } from './index.js';
export function verifyState(actual: string, expected: string): void;
export class SmartbookAuth {
  constructor(options: ServerOptions);
  readonly mode: IntegrationMode;
  readonly appId: string;
  exchangeCode(input: {
    code: string;
    redirectUri: string;
    verifier: string;
    state: string;
    expectedState: string;
    signal?: AbortSignal;
  }): Promise<{
    access_token: string;
    token_type: 'Bearer';
    expires_in: number;
    scope: string;
    mode: IntegrationMode;
  }>;
  userinfo(
    accessToken: string,
    options?: { signal?: AbortSignal }
  ): Promise<{
    sub: string;
    avatar: string;
    avatar_version: number;
    name?: string;
    email?: string;
    verified?: boolean;
    mode: IntegrationMode;
  }>;
}
