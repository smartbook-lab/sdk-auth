# @smartbook/auth

Integrate **Sign in with Smartbook** using an authorization code, S256 PKCE, user consent, and approval in Smartbook through SmartARC. This package provides a public authorization-request helper and a separate server client for exchanging codes and reading the approved profile.

[Developer Console](https://developers-console.smartbook.social) · [Integration guide](https://github.com/smartbook-lab/sdk-auth/blob/develop/docs/PRODUCTION.md) · [API contract](https://github.com/smartbook-lab/sdk-auth/blob/develop/docs/openapi.json) · [Security](https://github.com/smartbook-lab/sdk-auth/blob/develop/SECURITY.md) · [Source](https://github.com/smartbook-lab/sdk-auth/tree/develop)

## Requirements and installation

- Node.js **22 or later** for server operations, with Fetch and Web Crypto available.
- An **auth application** created in the Developer Console, its app ID, and its server app secret.
- An exact registered callback URL. Use HTTPS in hosted environments.
- A server session store with expiration and atomic consumption of login flows.

```sh
npm install @smartbook/auth
```

The package uses ESM and includes TypeScript declarations. It has no runtime dependencies. CommonJS consumers must use dynamic `import()`; a `require()` export is not provided.

```js
// Public helper: no app secret is required.
import { createAuthorizationRequest } from '@smartbook/auth';

// Backend only: never import into browser or native application bundles.
import { SmartbookAuth, verifyState, SmartbookError } from '@smartbook/auth/server';
```

For Next.js, keep the server import in server route handlers or other server-only modules. React, Nuxt client code, React Native, Flutter, iOS, and Android clients should use their own application backend for code exchange and session creation.

## How sign-in works

```mermaid
sequenceDiagram
  participant User
  participant App as Your application
  participant Backend as Your backend
  participant Smartbook
  User->>App: Choose Sign in with Smartbook
  App->>Backend: Start a session-bound login
  Backend->>Smartbook: Redirect with state and S256 challenge
  Smartbook->>User: Disclose required profile fields and request approval
  User->>Smartbook: Review and approve
  Smartbook->>Backend: Redirect with one-use code and state
  Backend->>Backend: Consume login flow and verify state
  Backend->>Smartbook: Exchange code with verifier and app credentials
  Backend->>Smartbook: Read consented profile with access token
  Backend->>App: Establish your application session
```

End users signing into your application do not need a developer account. Developer registration and the console's authenticator enrollment are separate from this flow.

## Configure your backend

Use server environment variables or a secret manager. The following `.env` is a template; replace the placeholders with values from your auth application.

```dotenv
SMARTBOOK_MODE=sandbox
SMARTBOOK_PORTAL_URL=https://developers.smartbook.social
SMARTBOOK_API_BASE_URL=https://developers.smartbook.social
SMARTBOOK_AUTH_APP_ID=replace_with_sandbox_auth_app_id
SMARTBOOK_AUTH_APP_SECRET=replace_with_sandbox_auth_app_secret
SMARTBOOK_AUTH_REDIRECT_URI=https://your-app.example/auth/smartbook/callback
```

Load these variables using your deployment platform or application's environment loader. The SDK does not load `.env` files. Keep real `.env` files out of Git. Never prefix secrets with client-exposed prefixes such as `NEXT_PUBLIC_`, `VITE_`, or `EXPO_PUBLIC_`.

```js
import { SmartbookAuth, createAuthorizationRequest } from '@smartbook/auth/server';

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing server configuration: ${name}`);
  return value;
}

const mode = required('SMARTBOOK_MODE');
if (!['sandbox', 'live'].includes(mode)) throw new Error('Invalid SMARTBOOK_MODE');

const appId = required('SMARTBOOK_AUTH_APP_ID');
const redirectUri = required('SMARTBOOK_AUTH_REDIRECT_URI');
const portalUrl = required('SMARTBOOK_PORTAL_URL');
const auth = new SmartbookAuth({
  baseUrl: required('SMARTBOOK_API_BASE_URL'),
  appId,
  secret: required('SMARTBOOK_AUTH_APP_SECRET'),
  mode,
  timeoutMs: 10000,
  maxRetries: 2,
});
```

API and portal URLs must be trusted server configuration. Do not derive them from request headers, query parameters, or user input: the configured API receives your app credentials. `baseUrl` is an origin, without `/v1`, another path, query, credentials, or fragment.

## Implement start and callback routes

The following framework-neutral example continues the configuration above. `flows` and `sessions` are application-owned adapters, **not SDK exports**. Implement them with your session framework and shared storage:

| Adapter | Required behavior |
| --- | --- |
| `flows.put(sessionId, state, record, ttlSeconds)` | Store verifier and fixed callback against the current browser session; expire after the supplied TTL. |
| `flows.take(sessionId, state)` | Atomically return and remove the matching, unexpired record only for that browser session. Return nothing for expired, missing, or consumed records. |
| `sessions.rotateAndSignIn(sessionId, identity)` | Rotate the session identifier and establish a signed-in application session. |

```js
// GET /auth/smartbook/start
async function beginSignIn(browserSessionId) {
  const request = await createAuthorizationRequest({
    portalUrl, appId, redirectUri, mode,
  });
  await flows.put(browserSessionId, request.state, {
    state: request.state,
    verifier: request.verifier,
    redirectUri,
  }, request.expiresIn);
  return request.url; // Send an HTTP redirect to this URL.
}

// GET /auth/smartbook/callback
async function completeSignIn(callbackUrl, browserSessionId) {
  const query = new URL(callbackUrl).searchParams;
  if (query.has('error')) throw new Error('Smartbook sign-in was not completed');
  const states = query.getAll('state');
  const codes = query.getAll('code');
  if (states.length !== 1 || codes.length !== 1) {
    throw new Error('Invalid sign-in callback');
  }
  const saved = await flows.take(browserSessionId, states[0]);
  if (!saved) throw new Error('Login expired or already used; restart sign-in');

  const token = await auth.exchangeCode({
    code: codes[0],
    state: states[0],
    expectedState: saved.state,
    verifier: saved.verifier,
    redirectUri: saved.redirectUri,
  });
  const user = await auth.userinfo(token.access_token);
  await sessions.rotateAndSignIn(browserSessionId, {
    smartbookSubject: user.sub,
    avatar: user.avatar,
    name: user.name,
    email: user.email,
    verified: user.verified,
  });
  return '/account'; // Fixed application destination after successful login.
}
```

Use a shared store when running multiple server instances. Bind login state to the initiating browser session and consume it once even when code exchange fails. Restart login after expiry, denial, state mismatch, or an uncertain exchange result. Send `Cache-Control: no-store` on authentication responses and prevent callback URLs from reaching analytics or request logs.

Use `HttpOnly`, `Secure` session cookies with an appropriate SameSite policy. A top-level cross-site GET callback commonly requires `SameSite=Lax`. Protect subsequent state-changing routes against CSRF, restrict post-login return destinations, and expire application sessions according to your policy. The SDK does not create or manage application cookies.

## Profile and consent

`userinfo` always returns name, email, and avatar after approved sign-in. Verified status remains optional. Users may decline the sign-in request rather than share the required fields.

`userinfo` returns these fields:

| Field | Meaning |
| --- | --- |
| `sub` | Stable Smartbook subject. Use this as the external identity key, scoped to the provider. |
| `avatar`, `avatar_version` | Always shared avatar reference and version. Show a fallback if the image is unavailable. |
| `name` | Required display name. Shared when the user approves sign-in. |
| `email` | Required email. Shared when the user approves sign-in. |
| `verified` | Optional Smartbook verified status. Present only when requested and shared. |
| `mode` | Integration mode of the response. |

Do not use names or email addresses as permanent identity keys, silently merge accounts on email alone, or interpret `verified` as a universal email-verification or authorization claim. Escape profile values when displaying them. Your application decides its own permissions after authenticating the identity.

## API reference

### `createAuthorizationRequest(options)`

Required: `portalUrl`, `appId`, `redirectUri`. Optional: `mode` (defaults to `sandbox`), `allowInsecureLocalhost` (defaults to `false`).

Returns `Promise<{ url, state, verifier, expiresIn }>`. The helper generates 32 random bytes each for state and verifier, derives an S256 PKCE challenge, and returns a login-flow lifetime of 120 seconds. Web Crypto is required. Persist the returned values on the backend and redirect to `url`.

### `new SmartbookAuth(options)`

| Option | Requirement / default |
| --- | --- |
| `baseUrl` | Required trusted HTTPS API origin. |
| `appId` | Required app ID matching `mode`. |
| `secret` | Required server app secret matching `mode`. |
| `mode` | `sandbox` by default; select `live` explicitly. |
| `allowInsecureLocalhost` | `false`; permits HTTP loopback URLs only in sandbox. |
| `timeoutMs` | `10000` per attempt; integer from 1 to 120000. |
| `maxRetries` | `2`; integer from 0 to 5. Code exchange is never automatically retried. |
| `retryDelayMs` | `200`; integer from 0 to 2000, with bounded backoff and jitter. |
| `fetch` | Optional trusted Fetch-compatible implementation; defaults to global Fetch. |

### `exchangeCode({ code, redirectUri, verifier, state, expectedState, signal })`

Verifies state with a constant-time comparison before contacting `POST /v1/token`. Returns `{ access_token, token_type, expires_in, scope, mode }`. Access tokens are opaque bearer credentials; read `expires_in` rather than assuming a lifetime. Keep tokens on your backend and discard them when no longer needed.

Code exchange is one-use and **never automatically retried**, including after timeouts or network errors. A lost response may mean the code was already consumed. Restart sign-in.

### `userinfo(accessToken, { signal }?)`

Calls `GET /v1/userinfo` with the bearer token and returns the approved profile described above. Safe reads may be retried according to the transport settings. Tokens are bound to their application, integration mode, and credential version.

### `verifyState(actual, expected)`

Throws `STATE_MISMATCH` unless both strings match, are between 32 and 256 characters, and satisfy the SDK's comparison checks. This helper does not provide storage, expiration, browser-session binding, or replay prevention; your flow store provides those controls.

## Required profile contract

Name and email are required in the userinfo response and TypeScript types. Deploy the matching backend and Smartbook approval-screen changes before upgrading a production integration. Grants that did not approve both fields must restart sign-in; they are not silently expanded. Verified status remains optional.

## Sandbox and live deployment

Sandbox belongs to the developer's application, independently of the Smartbook platform deployment. It does not bypass user approval or provide mock console authentication. Create separate sandbox and live applications and store their credentials independently.

For local sandbox testing, `allowInsecureLocalhost: true` can be passed to both the authorization helper and server client. Only HTTP `localhost`, `127.0.0.1`, and `[::1]` are allowed. Register the exact callback, including scheme, host, port, and path. Hosted and live integrations require HTTPS.

Before enabling live mode, register the production callback, install the matching live credentials, exercise consent denial and expired callbacks, verify session rotation, and test duplicate callback delivery. Secret rotation can invalidate outstanding grants; start a fresh login if an in-flight flow is invalidated.

## Errors, retries, and observability

```js
import { SmartbookError } from '@smartbook/auth/server';

try {
  const user = await auth.userinfo(accessToken);
  // Use the consented profile on your backend.
} catch (error) {
  if (!(error instanceof SmartbookError)) throw error;
  logger.warn('Smartbook request failed', {
    code: error.code, status: error.status, requestId: error.requestId,
  });
  // For expired authorization, restart sign-in through your application UI.
}
```

`logger` is your application logger; `accessToken` comes from a successful exchange. Do not log tokens, codes, verifiers, secrets, callback query strings, cookies, or SmartARC proofs.

| Error / outcome | Application response |
| --- | --- |
| `INVALID_CONFIGURATION`, `INVALID_ARGUMENT`, `CRYPTO_UNAVAILABLE`, `SERVER_ONLY` | Correct server configuration or runtime. |
| `STATE_MISMATCH` | Reject the callback and restart sign-in. |
| `INVALID_RESPONSE`, `MODE_MISMATCH` | Stop processing; investigate configuration or response contract. |
| `NETWORK_ERROR`, `TIMEOUT` | Restart an uncertain code exchange; bounded retries can apply to safe reads. |
| `ABORTED` | Stop work; do not treat cancellation as authentication success. |
| HTTP 401 / 403 | Review credentials, token validity, and application permissions. |
| HTTP 429 / transient 5xx | Respect backoff for safe reads; do not replay code exchange. |

Errors expose `code`, `status`, `retryable`, and optional `requestId` and `retryAfterMs`. `retryable` describes the failure category; it does not override the no-replay rule for exchanges. The transport retries transient 408, 429, 500, 502, 503, and 504 responses on retry-enabled operations. It caps retry waits at two seconds; a longer server `Retry-After` is surfaced through `retryAfterMs`. A caller `AbortSignal` cancels requests and retry waits.

## Security and compatibility

The transport requires HTTPS, rejects credential-bearing URL redirects, omits browser credentials, and bounds API responses to 256 KiB. These controls complement your backend's session management and access controls. Browser detection is a guardrail, not a substitute for keeping secrets out of client builds. Use only trusted custom Fetch implementations.

This SDK implements the documented JSON authorization-code contract with PKCE. It does not provide OIDC discovery, ID tokens, JWKS, refresh tokens, or a generic provider plug-in. It does not implement your application's logout or authorization policy. Read [SECURITY.md](https://github.com/smartbook-lab/sdk-auth/blob/develop/SECURITY.md) for reporting and release boundaries; the SDK has not undergone an independent security audit.

## Samples and further documentation

All examples use a backend to hold app secrets. Follow each sample's `docs/SETUP.md` from cloning through `.env` configuration and execution.

| Platform | Sample repository |
| --- | --- |
| HTML / JavaScript | [html-javascript-sample](https://github.com/smartbook-lab/html-javascript-sample/tree/develop) |
| React | [react-sample](https://github.com/smartbook-lab/react-sample/tree/develop) |
| Next.js | [next-sample](https://github.com/smartbook-lab/next-sample/tree/develop) |
| React Native | [react-native-sample](https://github.com/smartbook-lab/react-native-sample/tree/develop) |
| Flutter | [flutter-sample](https://github.com/smartbook-lab/flutter-sample/tree/develop) |
| Nuxt | [nuxt-sample](https://github.com/smartbook-lab/nuxt-sample/tree/develop) |
| iOS native | [ios-native-sample](https://github.com/smartbook-lab/ios-native-sample/tree/develop) |
| Android native | [android-native-sample](https://github.com/smartbook-lab/android-native-sample/tree/develop) |

See the [production integration guide](https://github.com/smartbook-lab/sdk-auth/blob/develop/docs/PRODUCTION.md) and [API contract](https://github.com/smartbook-lab/sdk-auth/blob/develop/docs/openapi.json). SmarteePay uses a separate application and the [`@smartbook/smarteepay`](https://github.com/smartbook-lab/sdk-smarteepay/tree/develop) package.

## Distribution and license

The npm package contains readable, non-minified JavaScript, TypeScript declarations, this README, and the complete `docs/PRODUCTION.md` integration guide. After installation, the guide is available at `node_modules/@smartbook/auth/docs/PRODUCTION.md`, including when working offline. The implementation is open source under the MIT license. Credentials must remain on your backend. Source and package are licensed under [MIT](LICENSE).
