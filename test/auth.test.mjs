import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const folder = process.env.SMARTBOOK_SDK_TEST_DIST === '1' ? 'dist' : 'src';
const {createAuthorizationRequest, SmartbookError: PublicError} = await import('../'+folder+'/index.js');
const {SmartbookAuth, verifyState, SmartbookError: ServerError} = await import('../'+folder+'/server.js');
const appId = 'sb_sandbox_' + 'A'.repeat(43),
  secret = 'sb_sandbox_secret_' + 'B'.repeat(43);
const paymentId = 'dp_sandbox_' + 'C'.repeat(43);
const options = {
  baseUrl: 'https://developer.smartbook.social',
  appId,
  secret,
  mode: 'sandbox',
  maxRetries: 0,
};
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

test('authorization uses random state, S256 PKCE and exact registered redirect', async () => {
  const input = {
    portalUrl: options.baseUrl,
    appId,
    redirectUri: 'https://client.example/callback',
    mode: 'sandbox',
  };
  const first = await createAuthorizationRequest(input),
    second = await createAuthorizationRequest(input),
    url = new URL(first.url);
  assert.notEqual(first.state, second.state);
  assert.notEqual(first.verifier, second.verifier);
  assert.equal(
    url.searchParams.get('code_challenge'),
    createHash('sha256').update(first.verifier).digest('base64url')
  );
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('redirect_uri'), input.redirectUri);
  await assert.rejects(
    createAuthorizationRequest({
      ...input,
      portalUrl: 'http://attacker.example',
    })
  );
  await assert.rejects(
    createAuthorizationRequest({
      ...input,
      redirectUri: 'https://user:secret@client.example/callback',
    })
  );
  await assert.rejects(
    createAuthorizationRequest({
      ...input,
      redirectUri: 'https://client.example/callback#token',
    })
  );
});
test('state rejection happens before credentials are sent', async () => {
  let calls = 0;
  const client = new SmartbookAuth({
    ...options,
    fetch: async () => {
      calls++;
      throw Error('Must not fetch');
    },
  });
  await assert.rejects(
    client.exchangeCode({
      code: 'C'.repeat(43),
      redirectUri: 'https://client.example/callback',
      verifier: 'V'.repeat(43),
      state: 'bad',
      expectedState: 'expected',
    }),
    (e) => e.code === 'STATE_MISMATCH'
  );
  assert.equal(calls, 0);
  assert.throws(() => verifyState('same', 'other'));
});
test('code exchange is server-authenticated and never automatically retried', async () => {
  let calls = 0;
  const client = new SmartbookAuth({
    ...options,
    maxRetries: 3,
    fetch: async (url, request) => {
      calls++;
      assert.equal(url, options.baseUrl + '/v1/token');
      assert.equal(request.redirect, 'error');
      assert.equal(request.credentials, 'omit');
      assert.equal(
        request.headers.Authorization,
        `Basic ${Buffer.from(`${appId}:${secret}`).toString('base64')}`
      );
      return json({ error: 'Temporarily unavailable' }, 503);
    },
  });
  await assert.rejects(
    client.exchangeCode({
      code: 'C'.repeat(43),
      redirectUri: 'https://client.example/callback',
      verifier: 'V'.repeat(43),
      state: 'S'.repeat(43),
      expectedState: 'S'.repeat(43),
    }),
    (e) => e.status === 503
  );
  assert.equal(calls, 1);
});
test('userinfo uses an access token and rejects cross-mode responses', async () => {
  const token = 'T'.repeat(43);
  const client = new SmartbookAuth({
    ...options,
    fetch: async (url, request) => {
      assert.equal(request.headers.Authorization, `Bearer ${token}`);
      return json({ sub: 'a'.repeat(24), mode: 'live' });
    },
  });
  await assert.rejects(
    client.userinfo(token),
    (e) => e.code === 'MODE_MISMATCH'
  );
});

test('public and server entry points preserve a shared error class', () => {
  assert.equal(PublicError, ServerError);
  assert.ok(new ServerError('example') instanceof PublicError);
});

test('userinfo requires name and email while verified status remains optional', async () => {
  const valid = {
    sub: 'a'.repeat(24), name: 'Example User', email: 'user@example.test',
    avatar: 'https://images.example.test/avatar.png', avatar_version: 1, mode: 'sandbox',
  };
  const read = data => new SmartbookAuth({ ...options, fetch: async () => json(data) }).userinfo('T'.repeat(43));
  assert.deepEqual(await read(valid), valid);
  assert.equal((await read({ ...valid, verified: true })).verified, true);
  for (const field of ['name', 'email']) {
    for (const value of [undefined, null, 123]) {
      await assert.rejects(read({ ...valid, [field]: value }), error => error.code === 'INVALID_RESPONSE');
    }
  }
});
