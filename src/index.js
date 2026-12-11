import { SmartbookError, secureUrl, validateMode } from './common.js';
export { SmartbookError } from './common.js';
const base64url = (bytes) => {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
/** Keep state and verifier in a short-lived server-side session. */
export async function createAuthorizationRequest({
  portalUrl,
  appId,
  redirectUri,
  mode = 'sandbox',
  allowInsecureLocalhost = false,
}) {
  validateMode(mode, appId);
  const portal = secureUrl(portalUrl, { mode, allowInsecureLocalhost }),
    redirect = secureUrl(redirectUri, {
      mode,
      allowInsecureLocalhost,
      redirect: true,
    });
  if (!globalThis.crypto?.getRandomValues || !globalThis.crypto?.subtle)
    throw new SmartbookError('A secure Web Crypto implementation is required', {
      code: 'CRYPTO_UNAVAILABLE',
    });
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32))),
    state = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
    )
  );
  const url = new URL('/oauth/authorize', portal);
  url.search = new URLSearchParams({
    app_id: appId,
    redirect_uri: redirect.href,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    response_type: 'code',
  });
  return { url: url.href, state, verifier, expiresIn: 120 };
}
