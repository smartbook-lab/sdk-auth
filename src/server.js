import { timingSafeEqual } from 'node:crypto';
import { ServerTransport } from './transport.js';
import { SmartbookError, secureUrl } from './common.js';
export { SmartbookError } from './common.js';
export { createAuthorizationRequest } from './index.js';
export function verifyState(actual, expected) {
  if (
    typeof actual !== 'string' ||
    typeof expected !== 'string' ||
    actual.length < 32 ||
    actual.length > 256 ||
    actual.length !== expected.length ||
    Buffer.byteLength(actual) !== Buffer.byteLength(expected) ||
    !timingSafeEqual(Buffer.from(actual), Buffer.from(expected))
  )
    throw new SmartbookError('Login state mismatch; restart sign-in', {
      code: 'STATE_MISMATCH',
    });
}
export class SmartbookAuth {
  #transport;
  #allowLocal;
  constructor(options) {
    this.#transport = new ServerTransport(options);
    this.mode = this.#transport.mode;
    this.appId = this.#transport.appId;
    this.#allowLocal = options.allowInsecureLocalhost || false;
    Object.freeze(this);
  }
  async exchangeCode({
    code,
    redirectUri,
    verifier,
    state,
    expectedState,
    signal,
  }) {
    verifyState(state, expectedState);
    if (
      typeof code !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(code) ||
      typeof verifier !== 'string' ||
      !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)
    )
      throw new SmartbookError('Invalid code or PKCE verifier', {
        code: 'INVALID_ARGUMENT',
      });
    const redirect = secureUrl(redirectUri, {
      mode: this.mode,
      allowInsecureLocalhost: this.#allowLocal,
      redirect: true,
    });
    // Code exchange is one-use. Never automatically replay it after an uncertain response.
    const data = await this.#transport.request('/v1/token', {
      method: 'POST',
      body: { code, redirect_uri: redirect.href, code_verifier: verifier },
      signal,
      retry: false,
    });
    if (
      data.mode !== this.mode ||
      data.token_type !== 'Bearer' ||
      typeof data.access_token !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(data.access_token) ||
      !Number.isSafeInteger(data.expires_in) ||
      data.expires_in < 1 ||
      typeof data.scope !== 'string'
    )
      throw new SmartbookError('Invalid token response', {
        code: 'INVALID_RESPONSE',
      });
    return data;
  }
  async userinfo(accessToken, { signal } = {}) {
    if (
      typeof accessToken !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(accessToken)
    )
      throw new SmartbookError('Invalid access token', {
        code: 'INVALID_ARGUMENT',
      });
    const data = await this.#transport.request('/v1/userinfo', {
      accessToken,
      signal,
    });
    if (
      data.mode !== this.mode ||
      typeof data.sub !== 'string' ||
      !/^[a-f0-9]{24}$/i.test(data.sub) ||
      (data.name !== undefined && typeof data.name !== 'string') ||
      typeof data.avatar !== 'string' ||
      !data.avatar.startsWith('https://') ||
      !Number.isSafeInteger(data.avatar_version) ||
      (data.email !== undefined && typeof data.email !== 'string') ||
      (data.verified !== undefined && typeof data.verified !== 'boolean')
    )
      throw new SmartbookError('Invalid identity response', {
        code: 'INVALID_RESPONSE',
      });
    return data;
  }
}
