# @smartbook/auth

Server authorization-code exchange and a public S256 PKCE authorization-request helper for Login with Smartbook. ESM with TypeScript declarations; Node.js 22+ for server operations.

## Install

```sh
npm install @smartbook/auth
```

For local source testing, run `npm pack` in this repository and install the generated tarball with npm; its package name and exports are unchanged.

## Imports and trust boundary

```js
import {createAuthorizationRequest} from '@smartbook/auth';
// Server only:
import {SmartbookAuth, verifyState, SmartbookError} from '@smartbook/auth/server';
```

The root export contains no app-secret client. The `/server` export uses Node built-ins and rejects execution in a document/browser environment. Do not import `/server` from a client component or a mobile bundle.

## End-to-end flow

```js
import { SmartbookAuth, createAuthorizationRequest } from '@smartbook/auth/server';

const request = await createAuthorizationRequest({
  portalUrl: 'https://developers.smartbook.social',
  appId: process.env.SMARTBOOK_APP_ID,
  redirectUri: 'https://your-app.example/callback',
  mode: 'sandbox'
});
// Save request.state and request.verifier in your server session.
// On callback, consume that session entry once:
const auth = new SmartbookAuth({
  baseUrl: 'https://developers.smartbook.social',
  appId: process.env.SMARTBOOK_APP_ID,
  secret: process.env.SMARTBOOK_APP_SECRET, mode: 'sandbox'
});
const tokens = await auth.exchangeCode({
  code: callback.code, state: callback.state, expectedState: saved.state,
  verifier: saved.verifier, redirectUri: 'https://your-app.example/callback'
});
const user = await auth.userinfo(tokens.access_token);
```

Consume the stored state/verifier only once, with a short TTL. Regenerate the application session ID after sign-in. Use HttpOnly, Secure cookies, a fixed allowlisted return destination and CSRF checks on subsequent mutations. Do not store app secrets or access tokens in localStorage.

## API reference

### createAuthorizationRequest(options)

Async helper. Required: `portalUrl`, `appId`, `redirectUri`; optional: `mode` (sandbox), `allowInsecureLocalhost` (false). Returns `{url,state,verifier,expiresIn:120}`. Both state and verifier use 32 bytes of secure randomness; PKCE uses SHA-256. Persist state/verifier on your server and navigate to url.

### new SmartbookAuth(options)

Required: `baseUrl`, `appId`, `secret`. Optional: `mode`, `allowInsecureLocalhost`, `timeoutMs`, `maxRetries`, `retryDelayMs`, and Fetch-compatible `fetch`. The base URL is the portal origin, without `/v1` or another path.

### exchangeCode({code,redirectUri,verifier,state,expectedState,signal})

Checks state using constant-time comparison before sending app credentials. Verifies input formats and exchanges JSON at `POST /v1/token`. Returns `{access_token,token_type,expires_in,scope,mode}`. The access token is opaque, not a JWT. **The exchange is never automatically retried**, even when maxRetries is configured. After a lost response, restart login rather than replay a possibly consumed code.

### userinfo(accessToken, {signal}?)

Calls `GET /v1/userinfo` using a Bearer token. Returns `{sub,avatar,avatar_version,name?,email?,verified?,mode}`. Avatar is always shared; optional claims are included only when requested and selected by the user. Sign-in is free. A token belongs to one app, mode and credential version. Keep the stable `sub` as identity; display names are not identifiers.

### verifyState(actual, expected)

Throws `STATE_MISMATCH` unless the callback state matches the server-stored state. Maximum length 256. The backend remains responsible for a one-use flow record, TTL and session binding.

## Compatibility limits

The server supports this JSON authorization-code contract with S256 PKCE. OIDC discovery, ID tokens, JWKS, refresh tokens and generic external OAuth provider interoperability are not implemented. End users signing into your app do not become developers. Portal registration and mandatory 2FA are separate from third-party app login.

## Security model

`mode` defaults to `sandbox`; live IDs/secrets require explicit `mode: 'live'`. Credentials and returned mode must match. HTTPS is mandatory. Only sandbox localhost HTTP can be enabled explicitly with `allowInsecureLocalhost: true`. URL credentials, fragments and API base-path ambiguity are rejected. Redirect following is disabled for credential-bearing API calls.

Server secrets are stored in private class fields. SDK errors do not retain raw request bodies or lower-level transport errors. Responses are bounded to 256 KiB and parsed/validated before use. Do not log your own options, authorization headers, tokens, PKCE verifiers, authorization codes or SmartARC proofs. Keep credentials in a server secret manager and rotate them after exposure.

The transport defaults to a 10-second timeout per attempt and two retries for safe reads/idempotent requests. `maxRetries` is bounded 0–5; `timeoutMs` is bounded 1–120000. Retry delays are bounded to two seconds. A longer server Retry-After is returned as retryAfterMs without an early automatic retry. A caller AbortSignal cancels both requests and retry waits. These are request bounds, not a promise about settlement timing.

## Errors

`SmartbookError` exposes `code`, `status`, `retryable` and optional `requestId`. Configuration/argument errors occur before any network request. `STATE_MISMATCH`, `MODE_MISMATCH`, `INVALID_RESPONSE`, `NETWORK_ERROR`, `TIMEOUT` and `ABORTED` are SDK codes. API failures retain the backend's code and HTTP status. Do not retry 400/401/403/409 by changing the idempotency key.

## Local verification and packaging

```sh
npm ci
npm test
npm run build
npm pack --dry-run
npm pack
```

The package allowlists `dist`, README, LICENSE, SECURITY, CHANGELOG and docs. It has no runtime dependencies. Version 0.1.1 adds a minified distribution to the initial SDK release. There has been no independent security audit. See SECURITY.md and docs/PRODUCTION.md for the release boundary.

## Consent flow

```mermaid
sequenceDiagram
  participant A0 as Your app
  participant A1 as Your backend
  participant A2 as Smartbook
  participant A3 as User
  A0->>A1: Begin sign-in
  A1->>A2: Redirect with state + PKCE
  A2->>A3: Choose optional shared fields
  A3->>A2: Approve in Smartbook
  A2->>A1: Return one-use code
  A1->>A2: Exchange code and read userinfo
  A1->>A0: Create your session
```

## Minified distribution

Published JavaScript is bundled and minified. Source maps and raw `src/` files are excluded from the npm package; TypeScript declarations and public API names are preserved. Source remains readable in this repository for review. Minification reduces package size and casual readability; it does not encrypt the SDK or protect app secrets. Keep secrets on your backend.

## Publish a new minified version

Maintainers can publish from a clean Git checkout with Node.js 22+, npm, a configured Git author and npm publish permission for `@smartbook`. Commit SDK source and documentation changes first. Sign in interactively so npm can require a passkey/security key:

```sh
npm login --auth-type=web --registry=https://registry.npmjs.org/
./publish.sh --dry-run  # build/test/package current version; no version/Git/registry writes
./publish.sh            # publish the next patch version
# Or select one increment or an explicit stable version:
./publish.sh minor
./publish.sh major
./publish.sh 1.0.0
```

Each real invocation publishes one version; the commands above are alternatives. The script installs locked build dependencies, increments package.json and package-lock.json, checks the version against npm, then builds/minifies and runs the source/dist tests and package-content checks. It publishes only the verified tarball. Source maps, raw source and the publisher script are excluded from the package. Build tooling is not a runtime dependency.

After validation it creates a local release commit and annotated `vX.Y.Z` tag, then calls npm publish with public access and the latest tag. npm may open a browser or request security-key approval. The script does not disable 2FA, embed tokens, change repository visibility, or push GitHub commits/tags. After reviewing a successful release, push its commit and tag yourself using the commands printed by the script.

Validation failures before the release commit restore both version files. If npm publish fails after the commit, the prepared version and tag are kept. Check the npm package/version first; if the request was accepted and is processing, wait instead of publishing again. If the version was not accepted, correct authentication and retry that same prepared version:

```sh
./publish.sh --current
```

Do not run the default patch command to retry an interrupted publish: it intentionally creates the next version. A published version cannot be overwritten. `--dry-run` allows local edits and always checks the current version; real publication requires a clean checkout. Run `npm run test:publish` to verify the workflow with mocked npm writes; it never publishes real packages.
