import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = path.resolve(__dirname, '..');

const testDatabaseUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error(
    'Tests require TEST_DATABASE_URL (or DATABASE_URL) pointing at a scratch *_test database'
  );
}
const databaseName = decodeURIComponent(new URL(testDatabaseUrl).pathname.replace(/^\//, ''));
if (!databaseName.endsWith('_test')) {
  throw new Error(`Refusing to run tests against non-test database "${databaseName}"`);
}

const TEST_JWT_SECRET = `test-secret-${crypto.randomBytes(16).toString('hex')}`;
const RUN_ID = crypto.randomBytes(4).toString('hex');
const PASSWORD = 'TestPassword123!';

const b64url = (value) => Buffer.from(value).toString('base64url');
const signToken = (userId, secret = TEST_JWT_SECRET) => {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payload = b64url(JSON.stringify({ userId, iat: now, exp: now + 3600 }));
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const getFreePort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });

const startServer = async (port) => {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      PORT: String(port),
      DATABASE_URL: testDatabaseUrl,
      PGSSLMODE: 'disable',
      JWT_SECRET: TEST_JWT_SECRET,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    output += chunk.toString();
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i += 1) {
    if (child.exitCode !== null) {
      throw new Error(`Server exited early (${child.exitCode}): ${output}`);
    }
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) break;
    } catch {}
    await sleep(150);
    if (i === 99) throw new Error(`Server did not start in time: ${output}`);
  }
  return { child, base, getOutput: () => output };
};

let server;
let base;
let db;
const createdUserIds = [];
const users = {};
const pins = {};

const api = async (method, route, { token, body, headers: extraHeaders = {} } = {}) => {
  const headers = { ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const response = await fetch(`${base}${route}`, { method, headers, body: payload });
  const text = await response.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: response.status, body: parsed };
};

const seedPin = async (userId, overrides = {}) => {
  const id = crypto.randomUUID();
  const pin = {
    id,
    title: `Test pin ${RUN_ID} ${id.slice(0, 6)}`,
    description: 'seeded test pin',
    image_url: `https://example.test/images/${id}.png`,
    link: 'https://example.test/link',
    category: 'art',
    user_id: userId,
    ...overrides,
  };
  await db.query(
    `INSERT INTO pins (id, title, description, image_url, link, category, user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [pin.id, pin.title, pin.description, pin.image_url, pin.link, pin.category, pin.user_id]
  );
  return pin;
};

const signupUser = async (name) => {
  const username = `${name}_${RUN_ID}`.slice(0, 20);
  const email = `${username}@example.test`;
  const result = await api('POST', '/api/auth/signup', {
    body: {
      email,
      password: PASSWORD,
      username,
      firstName: `Test${name}`,
      lastName: 'User',
    },
  });
  assert.equal(result.status, 201);
  createdUserIds.push(result.body.user.id);
  return {
    id: result.body.user.id,
    email,
    username,
    password: PASSWORD,
    token: result.body.token,
    user: result.body.user,
  };
};

before(async () => {
  db = new pg.Client({ connectionString: testDatabaseUrl, ssl: false });
  await db.connect();
  const port = await getFreePort();
  server = await startServer(port);
  base = server.base;

  users.alice = await signupUser('al');
  users.bob = await signupUser('bo');
  users.carol = await signupUser('ca');
  users.dave = await signupUser('da');

  pins.boardPin = await seedPin(users.alice.id, {
    title: `Board pin ${RUN_ID}`,
    category: 'art',
  });
  pins.quickPin = await seedPin(users.alice.id, {
    title: `Quick pin ${RUN_ID}`,
    category: 'art',
  });
  pins.likePin = await seedPin(users.alice.id, {
    title: `Like pin ${RUN_ID}`,
    category: 'art',
  });
  pins.commentPin = await seedPin(users.alice.id, {
    title: `Comment pin ${RUN_ID}`,
    category: 'art',
  });
  pins.cascadePin = await seedPin(users.alice.id, {
    title: `Cascade pin ${RUN_ID}`,
    category: 'art',
  });
  pins.nullCategoryPin = await seedPin(users.alice.id, {
    title: `Null category pin ${RUN_ID}`,
    category: null,
  });
  pins.bobPin = await seedPin(users.bob.id, {
    title: `Bob pin ${RUN_ID}`,
    category: 'art',
  });
});

after(async () => {
  if (db) {
    if (createdUserIds.length > 0) {
      await db.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [createdUserIds]);
    }
    await db.end();
  }
  if (server?.child && server.child.exitCode === null) {
    server.child.kill('SIGTERM');
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        server.child.kill('SIGKILL');
        resolve();
      }, 5000);
      server.child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
});

test('health and route 404 shape', async () => {
  const health = await api('GET', '/api/health');
  assert.equal(health.status, 200);
  assert.deepEqual(health.body, { message: 'Pixlery API is running!' });

  const missing = await api('GET', '/api/does-not-exist');
  assert.equal(missing.status, 404);
  assert.deepEqual(missing.body, { message: 'Route not found' });
});

test('auth: signup validation, duplicate checks, login and me', async () => {
  const missingFields = await api('POST', '/api/auth/signup', { body: {} });
  assert.equal(missingFields.status, 400);
  assert.equal(missingFields.body.message, 'All fields are required');

  const badEmail = await api('POST', '/api/auth/signup', {
    body: {
      email: 'not-an-email',
      password: PASSWORD,
      username: `zz_${RUN_ID}`,
      firstName: 'Z',
      lastName: 'Z',
    },
  });
  assert.equal(badEmail.status, 400);
  assert.equal(badEmail.body.message, 'Please enter a valid email address');

  const shortPassword = await api('POST', '/api/auth/signup', {
    body: {
      email: `short_${RUN_ID}@example.test`,
      password: '123',
      username: `sh_${RUN_ID}`,
      firstName: 'Z',
      lastName: 'Z',
    },
  });
  assert.equal(shortPassword.status, 400);
  assert.equal(shortPassword.body.message, 'Password must be at least 6 characters long');

  const invalidUsername = await api('POST', '/api/auth/signup', {
    body: {
      email: `badname_${RUN_ID}@example.test`,
      password: PASSWORD,
      username: 'a!',
      firstName: 'Z',
      lastName: 'Z',
    },
  });
  assert.equal(invalidUsername.status, 400);
  assert.match(invalidUsername.body.message, /Username must be/);

  const longNames = await api('POST', '/api/auth/signup', {
    body: {
      email: `long_${RUN_ID}@example.test`,
      password: PASSWORD,
      username: `lo_${RUN_ID}`,
      firstName: 'x'.repeat(51),
      lastName: 'Z',
    },
  });
  assert.equal(longNames.status, 400);
  assert.equal(longNames.body.message, 'Names must be 50 characters or fewer');

  const duplicateEmail = await api('POST', '/api/auth/signup', {
    body: {
      email: users.alice.email,
      password: PASSWORD,
      username: `dup_${RUN_ID}`,
      firstName: 'Dup',
      lastName: 'User',
    },
  });
  assert.equal(duplicateEmail.status, 400);
  assert.equal(duplicateEmail.body.message, 'Email already exists');

  const duplicateUsername = await api('POST', '/api/auth/signup', {
    body: {
      email: `dupuser_${RUN_ID}@example.test`,
      password: PASSWORD,
      username: users.alice.username,
      firstName: 'Dup',
      lastName: 'User',
    },
  });
  assert.equal(duplicateUsername.status, 400);
  assert.equal(duplicateUsername.body.message, 'Username already exists');

  const signupKeys = Object.keys(users.alice.user).sort();
  assert.deepEqual(signupKeys, [
    'avatar_url',
    'bio',
    'created_at',
    'email',
    'first_name',
    'id',
    'last_name',
    'username',
  ]);
  assert.equal(users.alice.user.bio, '');
  assert.match(users.alice.user.avatar_url, /ui-avatars\.com/);

  const wrongPassword = await api('POST', '/api/auth/login', {
    body: { email: users.alice.email, password: 'WrongPassword!' },
  });
  assert.equal(wrongPassword.status, 401);
  assert.equal(wrongPassword.body.message, 'Invalid email or password');

  const unknownEmail = await api('POST', '/api/auth/login', {
    body: { email: `missing_${RUN_ID}@example.test`, password: PASSWORD },
  });
  assert.equal(unknownEmail.status, 401);
  assert.equal(unknownEmail.body.message, 'Invalid email or password');

  const missingLogin = await api('POST', '/api/auth/login', { body: {} });
  assert.equal(missingLogin.status, 400);
  assert.equal(missingLogin.body.message, 'Email and password are required');

  const login = await api('POST', '/api/auth/login', {
    body: { email: users.alice.email.toUpperCase(), password: PASSWORD },
  });
  assert.equal(login.status, 200);
  assert.equal(login.body.message, 'Login successful');
  assert.equal(typeof login.body.token, 'string');
  assert.equal(login.body.user.email, users.alice.email);
  assert.equal('password_hash' in login.body.user, false);
  assert.deepEqual(Object.keys(login.body.user).sort(), [
    'avatar_url',
    'bio',
    'created_at',
    'email',
    'first_name',
    'id',
    'last_name',
    'updated_at',
    'username',
  ]);

  const me = await api('GET', '/api/auth/me', { token: users.alice.token });
  assert.equal(me.status, 200);
  assert.deepEqual(me.body.user, login.body.user);

  const unauthMe = await api('GET', '/api/auth/me');
  assert.equal(unauthMe.status, 401);
  assert.equal(unauthMe.body.message, 'Access token required');

  const badToken = await api('GET', '/api/auth/me', { token: 'not-a-jwt' });
  assert.equal(badToken.status, 401);
  assert.equal(badToken.body.message, 'Invalid or expired token');

  const nonexistentToken = await api('GET', '/api/auth/me', {
    token: signToken(crypto.randomUUID()),
  });
  assert.equal(nonexistentToken.status, 401);
  assert.equal(nonexistentToken.body.message, 'Invalid or expired token');

  const invalidUuidToken = await api('GET', '/api/auth/me', { token: signToken('not-a-uuid') });
  assert.equal(invalidUuidToken.status, 401);
  assert.equal(invalidUuidToken.body.message, 'Invalid or expired token');

  const existingName = await api(
    'GET',
    `/api/auth/check-username?username=${encodeURIComponent(users.alice.username)}`
  );
  assert.equal(existingName.status, 200);
  assert.deepEqual(existingName.body, { available: false });

  const newName = await api('GET', `/api/auth/check-username?username=free_${RUN_ID}`);
  assert.equal(newName.status, 200);
  assert.deepEqual(newName.body, { available: true });

  const invalidName = await api('GET', '/api/auth/check-username?username=a!');
  assert.equal(invalidName.status, 200);
  assert.deepEqual(invalidName.body, { available: false, message: 'Invalid username format' });
});

test('users: search, profile counts, user pins and validation', async () => {
  const search = await api('GET', `/api/users/search?q=${encodeURIComponent(users.alice.username)}`);
  assert.equal(search.status, 200);
  assert.ok(search.body.users.some((u) => u.id === users.alice.id));
  const found = search.body.users[0];
  assert.deepEqual(Object.keys(found).sort(), [
    'avatar_url',
    'bio',
    'first_name',
    'id',
    'last_name',
    'username',
  ]);
  assert.equal('email' in found, false);

  const underscoreSearch = await api('GET', '/api/users/search?q=_&limit=50');
  assert.equal(underscoreSearch.status, 200);
  assert.ok(underscoreSearch.body.users.every((u) => u.username.includes('_')));

  const emptySearch = await api('GET', '/api/users/search?q=');
  assert.equal(emptySearch.status, 200);
  assert.deepEqual(emptySearch.body, { users: [] });

  const sanitizedEmpty = await api('GET', '/api/users/search?q=%25%2C()');
  assert.equal(sanitizedEmpty.status, 200);
  assert.deepEqual(sanitizedEmpty.body, { users: [] });

  const profile = await api('GET', `/api/users/${users.alice.id}`);
  assert.equal(profile.status, 200);
  const dbCounts = (
    await db.query(
      `SELECT
         (SELECT COUNT(*)::int FROM pins WHERE user_id = $1) AS pins_count,
         (SELECT COUNT(*)::int FROM user_follows WHERE following_id = $1) AS followers_count,
         (SELECT COUNT(*)::int FROM user_follows WHERE follower_id = $1) AS following_count,
         (SELECT COUNT(*)::int FROM boards WHERE user_id = $1) AS boards_count`,
      [users.alice.id]
    )
  ).rows[0];
  assert.equal(profile.body.pins_count, dbCounts.pins_count);
  assert.equal(profile.body.followers_count, dbCounts.followers_count);
  assert.equal(profile.body.following_count, dbCounts.following_count);
  assert.equal(profile.body.boards_count, dbCounts.boards_count);
  assert.equal(typeof profile.body.pins_count, 'number');
  assert.equal(typeof profile.body.is_following, 'boolean');
  assert.equal(profile.body.is_following, false);
  assert.equal('email' in profile.body, false);
  assert.equal('password_hash' in profile.body, false);

  const profileWithBob = await api('GET', `/api/users/${users.alice.id}`, {
    token: users.bob.token,
  });
  assert.equal(profileWithBob.status, 200);
  assert.equal(profileWithBob.body.is_following, false);

  const userPins = await api('GET', `/api/users/${users.alice.id}/pins?limit=2&page=1`);
  assert.equal(userPins.status, 200);
  assert.equal(userPins.body.pins.length, 2);
  assert.equal(userPins.body.page, 1);
  assert.equal(userPins.body.hasMore, true);
  const shapedPin = userPins.body.pins[0];
  assert.deepEqual(Object.keys(shapedPin).sort(), [
    'category',
    'created_at',
    'description',
    'id',
    'image_url',
    'liked',
    'likes_count',
    'link',
    'saved',
    'saves_count',
    'title',
    'updated_at',
    'user_id',
    'users',
  ]);
  assert.deepEqual(Object.keys(shapedPin.users).sort(), [
    'avatar_url',
    'first_name',
    'id',
    'last_name',
    'username',
  ]);
  assert.equal(shapedPin.liked, false);
  assert.equal(shapedPin.saved, false);
  assert.equal(shapedPin.likes_count, 0);

  const noAuthPatch = await api('PATCH', `/api/users/${users.alice.id}`, {
    body: { bio: 'nope' },
  });
  assert.equal(noAuthPatch.status, 401);

  const wrongUserPatch = await api('PATCH', `/api/users/${users.alice.id}`, {
    token: users.bob.token,
    body: { bio: 'nope' },
  });
  assert.equal(wrongUserPatch.status, 403);
  assert.equal(wrongUserPatch.body.message, 'Not authorized to edit this profile');

  const emptyPatch = await api('PATCH', `/api/users/${users.alice.id}`, {
    token: users.alice.token,
    body: {},
  });
  assert.equal(emptyPatch.status, 400);
  assert.equal(emptyPatch.body.message, 'No fields to update');

  const emptyFirstName = await api('PATCH', `/api/users/${users.alice.id}`, {
    token: users.alice.token,
    body: { first_name: '   ' },
  });
  assert.equal(emptyFirstName.status, 400);
  assert.equal(emptyFirstName.body.message, 'First name is required');

  const longLastName = await api('PATCH', `/api/users/${users.alice.id}`, {
    token: users.alice.token,
    body: { last_name: 'x'.repeat(51) },
  });
  assert.equal(longLastName.status, 400);
  assert.equal(longLastName.body.message, 'Last name must be 50 characters or fewer');

  const invalidUsername = await api('PATCH', `/api/users/${users.alice.id}`, {
    token: users.alice.token,
    body: { username: 'bad name' },
  });
  assert.equal(invalidUsername.status, 400);
  assert.match(invalidUsername.body.message, /Username must be/);

  const duplicateUsername = await api('PATCH', `/api/users/${users.alice.id}`, {
    token: users.alice.token,
    body: { username: users.bob.username },
  });
  assert.equal(duplicateUsername.status, 400);
  assert.equal(duplicateUsername.body.message, 'Username already exists');

  const longBio = await api('PATCH', `/api/users/${users.alice.id}`, {
    token: users.alice.token,
    body: { bio: 'x'.repeat(301) },
  });
  assert.equal(longBio.status, 400);
  assert.equal(longBio.body.message, 'Bio must be 300 characters or fewer');

  const update = await api('PATCH', `/api/users/${users.alice.id}`, {
    token: users.alice.token,
    body: { first_name: 'AliceUpdated', bio: `bio ${RUN_ID}` },
  });
  assert.equal(update.status, 200);
  assert.deepEqual(Object.keys(update.body.user).sort(), [
    'avatar_url',
    'bio',
    'created_at',
    'email',
    'first_name',
    'id',
    'last_name',
    'username',
  ]);
  assert.equal(update.body.user.first_name, 'AliceUpdated');
  assert.equal(update.body.user.bio, `bio ${RUN_ID}`);

  const avatarNoAuth = await api('POST', `/api/users/${users.alice.id}/avatar`);
  assert.equal(avatarNoAuth.status, 401);
  const avatarWrongUser = await api('POST', `/api/users/${users.alice.id}/avatar`, {
    token: users.bob.token,
  });
  assert.equal(avatarWrongUser.status, 403);
  const avatarNoFile = await api('POST', `/api/users/${users.alice.id}/avatar`, {
    token: users.alice.token,
  });
  assert.equal(avatarNoFile.status, 400);
  assert.equal(avatarNoFile.body.message, 'Avatar image is required');
});

test('boards: ownership, privacy, enrichment, saves, moving and deletion', async () => {
  const initial = await api('GET', `/api/boards/user/${users.alice.id}`);
  assert.equal(initial.status, 200);
  assert.deepEqual(initial.body, { boards: [], enabled: true });

  const noAuth = await api('POST', '/api/boards', { body: { name: 'Nope' } });
  assert.equal(noAuth.status, 401);

  for (const [body, message] of [
    [{ name: '   ' }, 'Board name is required'],
    [{ name: 'x'.repeat(51) }, 'Board name must be 50 characters or fewer'],
    [{ name: 'ok', description: 'x'.repeat(301) }, 'Description must be 300 characters or fewer'],
  ]) {
    const bad = await api('POST', '/api/boards', { token: users.alice.token, body });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.message, message);
  }

  const boardA = await api('POST', '/api/boards', {
    token: users.alice.token,
    body: { name: `Public board ${RUN_ID}`, description: 'public board' },
  });
  assert.equal(boardA.status, 201);
  assert.equal(boardA.body.pins_count, 0);
  assert.equal(boardA.body.cover_url, null);
  assert.equal(boardA.body.users.id, users.alice.id);
  assert.equal(boardA.body.is_private, false);
  assert.equal(boardA.body.description, 'public board');
  assert.equal(typeof boardA.body.created_at, 'string');
  assert.match(boardA.body.created_at, /^\d{4}-\d{2}-\d{2}T.*\+00:00$/);

  const boardB = await api('POST', '/api/boards', {
    token: users.alice.token,
    body: { name: `Private board ${RUN_ID}`, is_private: true },
  });
  assert.equal(boardB.status, 201);
  assert.equal(boardB.body.is_private, true);

  const duplicateBoard = await api('POST', '/api/boards', {
    token: users.alice.token,
    body: { name: `public board ${RUN_ID}` },
  });
  assert.equal(duplicateBoard.status, 400);
  assert.equal(duplicateBoard.body.message, 'You already have a board with that name');

  const bobBoard = await api('POST', '/api/boards', {
    token: users.bob.token,
    body: { name: `Bob board ${RUN_ID}` },
  });
  assert.equal(bobBoard.status, 201);

  const aliceList = await api('GET', `/api/boards/user/${users.alice.id}`, {
    token: users.alice.token,
  });
  assert.equal(aliceList.status, 200);
  assert.equal(aliceList.body.enabled, true);
  assert.ok(aliceList.body.boards.some((b) => b.id === boardB.body.id));

  const bobView = await api('GET', `/api/boards/user/${users.alice.id}`, {
    token: users.bob.token,
  });
  assert.equal(bobView.status, 200);
  assert.ok(bobView.body.boards.some((b) => b.id === boardA.body.id));
  assert.ok(bobView.body.boards.every((b) => b.id !== boardB.body.id));

  const anonView = await api('GET', `/api/boards/user/${users.alice.id}`);
  assert.equal(anonView.status, 200);
  assert.ok(anonView.body.boards.every((b) => !b.is_private));

  const publicDetail = await api('GET', `/api/boards/${boardA.body.id}`);
  assert.equal(publicDetail.status, 200);
  assert.deepEqual(publicDetail.body, {
    board: { ...boardA.body, pins_count: 0, cover_url: null },
    pins: [],
  });

  const privateBob = await api('GET', `/api/boards/${boardB.body.id}`, {
    token: users.bob.token,
  });
  assert.equal(privateBob.status, 403);
  assert.equal(privateBob.body.message, 'This board is private');

  const privateOwner = await api('GET', `/api/boards/${boardB.body.id}`, {
    token: users.alice.token,
  });
  assert.equal(privateOwner.status, 200);
  assert.equal(privateOwner.body.board.id, boardB.body.id);

  const patchNoAuth = await api('PATCH', `/api/boards/${boardA.body.id}`, {
    body: { description: 'x' },
  });
  assert.equal(patchNoAuth.status, 401);

  const patchWrongOwner = await api('PATCH', `/api/boards/${boardA.body.id}`, {
    token: users.bob.token,
    body: { description: 'x' },
  });
  assert.equal(patchWrongOwner.status, 403);
  assert.equal(patchWrongOwner.body.message, 'Not authorized to edit this board');

  const patchEmpty = await api('PATCH', `/api/boards/${boardA.body.id}`, {
    token: users.alice.token,
    body: {},
  });
  assert.equal(patchEmpty.status, 400);
  assert.equal(patchEmpty.body.message, 'No fields to update');

  const patchBadName = await api('PATCH', `/api/boards/${boardA.body.id}`, {
    token: users.alice.token,
    body: { name: '   ' },
  });
  assert.equal(patchBadName.status, 400);
  assert.equal(patchBadName.body.message, 'Board name cannot be empty');

  const patchDuplicate = await api('PATCH', `/api/boards/${boardA.body.id}`, {
    token: users.alice.token,
    body: { name: boardB.body.name },
  });
  assert.equal(patchDuplicate.status, 400);
  assert.equal(patchDuplicate.body.message, 'You already have a board with that name');

  const patchLongDesc = await api('PATCH', `/api/boards/${boardA.body.id}`, {
    token: users.alice.token,
    body: { description: 'x'.repeat(301) },
  });
  assert.equal(patchLongDesc.status, 400);
  assert.equal(patchLongDesc.body.message, 'Description must be 300 characters or fewer');

  const patched = await api('PATCH', `/api/boards/${boardA.body.id}`, {
    token: users.alice.token,
    body: { description: 'updated description' },
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.description, 'updated description');
  assert.equal(patched.body.pins_count, 0);
  assert.equal(patched.body.cover_url, null);
  assert.equal(patched.body.users.id, users.alice.id);

  // Save/move pin between boards.
  const saveMissingPin = await api('POST', `/api/pins/${crypto.randomUUID()}/save`, {
    token: users.alice.token,
    body: { boardId: boardA.body.id },
  });
  assert.equal(saveMissingPin.status, 404);
  assert.equal(saveMissingPin.body.message, 'Pin not found');

  const saveInvalidBoard = await api('POST', `/api/pins/${pins.boardPin.id}/save`, {
    token: users.alice.token,
    body: { boardId: 'not-a-uuid' },
  });
  assert.equal(saveInvalidBoard.status, 500);
  assert.equal(saveInvalidBoard.body.message, 'Failed to verify board');

  const saveMissingBoard = await api('POST', `/api/pins/${pins.boardPin.id}/save`, {
    token: users.alice.token,
    body: { boardId: crypto.randomUUID() },
  });
  assert.equal(saveMissingBoard.status, 404);
  assert.equal(saveMissingBoard.body.message, 'Board not found');

  const saveNotOwner = await api('POST', `/api/pins/${pins.boardPin.id}/save`, {
    token: users.alice.token,
    body: { boardId: bobBoard.body.id },
  });
  assert.equal(saveNotOwner.status, 403);
  assert.equal(saveNotOwner.body.message, 'Not authorized to use this board');

  const saveToA = await api('POST', `/api/pins/${pins.boardPin.id}/save`, {
    token: users.alice.token,
    body: { boardId: boardA.body.id },
  });
  assert.equal(saveToA.status, 200);
  assert.deepEqual(saveToA.body, {
    message: 'Pin saved to board',
    saved: true,
    boardId: boardA.body.id,
  });

  const boardADetail = await api('GET', `/api/boards/${boardA.body.id}`);
  assert.equal(boardADetail.status, 200);
  assert.equal(boardADetail.body.board.pins_count, 1);
  assert.equal(boardADetail.body.board.cover_url, pins.boardPin.image_url);
  assert.equal(boardADetail.body.pins.length, 1);
  assert.equal(boardADetail.body.pins[0].id, pins.boardPin.id);
  assert.equal(boardADetail.body.pins[0].likes_count, 0);

  const boardAList = await api('GET', `/api/boards/user/${users.alice.id}`);
  const enrichedA = boardAList.body.boards.find((b) => b.id === boardA.body.id);
  assert.equal(enrichedA.pins_count, 1);
  assert.equal(enrichedA.cover_url, pins.boardPin.image_url);

  const moveToB = await api('POST', `/api/pins/${pins.boardPin.id}/save`, {
    token: users.alice.token,
    body: { boardId: boardB.body.id },
  });
  assert.equal(moveToB.status, 200);
  assert.equal(moveToB.body.boardId, boardB.body.id);

  const listAfterMove = await api('GET', `/api/boards/user/${users.alice.id}`, {
    token: users.alice.token,
  });
  const enrichedAAfter = listAfterMove.body.boards.find((b) => b.id === boardA.body.id);
  const enrichedBAfter = listAfterMove.body.boards.find((b) => b.id === boardB.body.id);
  assert.equal(enrichedAAfter.pins_count, 0);
  assert.equal(enrichedAAfter.cover_url, null);
  assert.equal(enrichedBAfter.pins_count, 1);
  assert.equal(enrichedBAfter.cover_url, pins.boardPin.image_url);

  const savedList = await api('GET', `/api/users/${users.alice.id}/saved?limit=5`, {
    token: users.alice.token,
  });
  assert.equal(savedList.status, 200);
  const savedBoardPin = savedList.body.pins.find((p) => p.id === pins.boardPin.id);
  assert.ok(savedBoardPin);
  assert.equal(savedBoardPin.board_id, boardB.body.id);
  assert.equal(savedBoardPin.board_name, boardB.body.name);
  assert.equal(savedBoardPin.saved, true);
  assert.equal(savedBoardPin.users.id, users.alice.id);

  // Delete private board: save row stays with board_id set null.
  const deleteNoAuth = await api('DELETE', `/api/boards/${boardB.body.id}`);
  assert.equal(deleteNoAuth.status, 401);
  const deleteWrongOwner = await api('DELETE', `/api/boards/${boardB.body.id}`, {
    token: users.bob.token,
  });
  assert.equal(deleteWrongOwner.status, 403);
  assert.equal(deleteWrongOwner.body.message, 'Not authorized to delete this board');
  const deleteBoard = await api('DELETE', `/api/boards/${boardB.body.id}`, {
    token: users.alice.token,
  });
  assert.equal(deleteBoard.status, 200);
  assert.deepEqual(deleteBoard.body, { message: 'Board deleted successfully' });

  const savedAfterBoardDelete = await api('GET', `/api/users/${users.alice.id}/saved?limit=5`, {
    token: users.alice.token,
  });
  const orphanedBoardPin = savedAfterBoardDelete.body.pins.find((p) => p.id === pins.boardPin.id);
  assert.ok(orphanedBoardPin);
  assert.equal(orphanedBoardPin.board_id, null);
  assert.equal(orphanedBoardPin.board_name, null);
});

test('pins: feed filters, pagination, detail, related and patch', async () => {
  const feed = await api('GET', '/api/pins?limit=2&page=1');
  assert.equal(feed.status, 200);
  assert.equal(feed.body.page, 1);
  assert.equal(feed.body.pins.length, 2);
  assert.equal(feed.body.hasMore, true);
  assert.equal(typeof feed.body.pins[0].likes_count, 'number');

  const page2 = await api('GET', '/api/pins?limit=2&page=2');
  assert.equal(page2.status, 200);
  assert.notEqual(page2.body.pins[0].id, feed.body.pins[0].id);

  const search = await api('GET', `/api/pins?limit=50&search=${encodeURIComponent(RUN_ID)}`);
  assert.equal(search.status, 200);
  const foundTitles = search.body.pins.map((p) => p.title);
  assert.ok(foundTitles.some((title) => title.includes(`Board pin ${RUN_ID}`)));
  assert.ok(foundTitles.some((title) => title.includes(`Bob pin ${RUN_ID}`)));

  const category = await api('GET', '/api/pins?limit=50&category=art');
  assert.equal(category.status, 200);
  assert.ok(category.body.pins.every((p) => p.category === 'art'));

  const excluded = await api(
    'GET',
    `/api/pins?limit=50&search=${encodeURIComponent(RUN_ID)}&exclude=${pins.nullCategoryPin.id}`
  );
  assert.equal(excluded.status, 200);
  assert.ok(excluded.body.pins.every((p) => p.id !== pins.nullCategoryPin.id));

  const feedFollowingNoAuth = await api('GET', '/api/pins?limit=5&feed=following');
  assert.equal(feedFollowingNoAuth.status, 200);
  assert.deepEqual(feedFollowingNoAuth.body, { pins: [], page: 1, hasMore: false });

  const feedFollowingEmpty = await api('GET', '/api/pins?limit=5&feed=following', {
    token: users.bob.token,
  });
  assert.equal(feedFollowingEmpty.status, 200);
  assert.deepEqual(feedFollowingEmpty.body, { pins: [], page: 1, hasMore: false });

  const detailNoAuth = await api('GET', `/api/pins/${pins.likePin.id}`);
  assert.equal(detailNoAuth.status, 200);
  assert.equal(detailNoAuth.body.id, pins.likePin.id);
  assert.deepEqual(Object.keys(detailNoAuth.body).sort(), [
    'author_is_following',
    'category',
    'comments_count',
    'created_at',
    'description',
    'id',
    'image_url',
    'liked',
    'likes_count',
    'link',
    'saved',
    'saves_count',
    'title',
    'updated_at',
    'user_id',
    'users',
  ]);
  assert.equal(detailNoAuth.body.liked, false);
  assert.equal(detailNoAuth.body.saved, false);
  assert.equal(detailNoAuth.body.comments_count, 0);
  assert.equal(detailNoAuth.body.author_is_following, false);
  assert.equal(detailNoAuth.body.users.id, users.alice.id);

  const related = await api('GET', `/api/pins/${pins.likePin.id}/related?limit=8`);
  assert.equal(related.status, 200);
  assert.equal(related.body.pins.length, 8);
  assert.ok(related.body.pins.every((p) => p.id !== pins.likePin.id));
  assert.equal(new Set(related.body.pins.map((p) => p.id)).size, 8);

  const relatedFallback = await api('GET', `/api/pins/${pins.nullCategoryPin.id}/related?limit=3`);
  assert.equal(relatedFallback.status, 200);
  assert.equal(relatedFallback.body.pins.length, 3);
  assert.ok(relatedFallback.body.pins.every((p) => p.id !== pins.nullCategoryPin.id));

  const patchNoAuth = await api('PATCH', `/api/pins/${pins.bobPin.id}`, {
    body: { title: 'Nope' },
  });
  assert.equal(patchNoAuth.status, 401);
  const patchWrongOwner = await api('PATCH', `/api/pins/${pins.bobPin.id}`, {
    token: users.alice.token,
    body: { title: 'Nope' },
  });
  assert.equal(patchWrongOwner.status, 403);

  const patchEmpty = await api('PATCH', `/api/pins/${pins.bobPin.id}`, {
    token: users.bob.token,
    body: {},
  });
  assert.equal(patchEmpty.status, 400);
  assert.equal(patchEmpty.body.message, 'No fields to update');

  const patchBadTitle = await api('PATCH', `/api/pins/${pins.bobPin.id}`, {
    token: users.bob.token,
    body: { title: '   ' },
  });
  assert.equal(patchBadTitle.status, 400);
  assert.equal(patchBadTitle.body.message, 'Title cannot be empty');

  const patchLongTitle = await api('PATCH', `/api/pins/${pins.bobPin.id}`, {
    token: users.bob.token,
    body: { title: 'x'.repeat(101) },
  });
  assert.equal(patchLongTitle.status, 400);
  assert.equal(patchLongTitle.body.message, 'Title must be 100 characters or fewer');

  const patchLongDesc = await api('PATCH', `/api/pins/${pins.bobPin.id}`, {
    token: users.bob.token,
    body: { description: 'x'.repeat(501) },
  });
  assert.equal(patchLongDesc.status, 400);
  assert.equal(patchLongDesc.body.message, 'Description must be 500 characters or fewer');

  const patchBadLink = await api('PATCH', `/api/pins/${pins.bobPin.id}`, {
    token: users.bob.token,
    body: { link: 'http://' },
  });
  assert.equal(patchBadLink.status, 400);
  assert.equal(patchBadLink.body.message, 'Destination link must be a valid URL');

  const patchBadCategory = await api('PATCH', `/api/pins/${pins.bobPin.id}`, {
    token: users.bob.token,
    body: { category: 'nope' },
  });
  assert.equal(patchBadCategory.status, 400);
  assert.equal(patchBadCategory.body.message, 'Invalid category');

  const patchPin = await api('PATCH', `/api/pins/${pins.bobPin.id}`, {
    token: users.bob.token,
    body: {
      title: `Updated bob pin ${RUN_ID}`,
      description: 'updated description',
      link: 'example.test/new-link',
      category: 'food',
    },
  });
  assert.equal(patchPin.status, 200);
  assert.equal(patchPin.body.title, `Updated bob pin ${RUN_ID}`);
  assert.equal(patchPin.body.description, 'updated description');
  assert.equal(patchPin.body.link, 'https://example.test/new-link');
  assert.equal(patchPin.body.category, 'food');
  assert.equal('pin_likes' in patchPin.body, false);
  assert.equal('pin_saves' in patchPin.body, false);
  assert.equal(patchPin.body.likes_count, 0);
  assert.equal(patchPin.body.users.id, users.bob.id);

  const createNoFile = await api('POST', '/api/pins', {
    token: users.alice.token,
    body: { title: 'No image' },
  });
  assert.equal(createNoFile.status, 400);
});

test('pins: like toggle, pending unlike, saved state and quick save default board', async () => {
  const noAuthLike = await api('POST', `/api/pins/${pins.likePin.id}/like`);
  assert.equal(noAuthLike.status, 401);

  const missingLike = await api('POST', `/api/pins/${crypto.randomUUID()}/like`, {
    token: users.bob.token,
  });
  assert.equal(missingLike.status, 404);
  assert.equal(missingLike.body.message, 'Pin not found');

  const beforeLikes = await api('GET', `/api/pins/${pins.likePin.id}`);
  const startCount = beforeLikes.body.likes_count;

  const like = await api('POST', `/api/pins/${pins.likePin.id}/like`, {
    token: users.bob.token,
  });
  assert.equal(like.status, 200);
  assert.deepEqual(like.body, {
    message: 'Pin liked',
    liked: true,
    likes_count: startCount + 1,
  });

  const bobDetail = await api('GET', `/api/pins/${pins.likePin.id}`, {
    token: users.bob.token,
  });
  assert.equal(bobDetail.body.liked, true);
  assert.equal(bobDetail.body.likes_count, startCount + 1);
  assert.equal(bobDetail.body.saved, false);

  const quickSave = await api('POST', `/api/pins/${pins.likePin.id}/save`, {
    token: users.bob.token,
    body: {},
  });
  assert.equal(quickSave.status, 200);
  assert.equal(quickSave.body.message, 'Pin saved');
  assert.equal(quickSave.body.saved, true);
  assert.equal(typeof quickSave.body.boardId, 'string');

  const bobDetailSaved = await api('GET', `/api/pins/${pins.likePin.id}`, {
    token: users.bob.token,
  });
  assert.equal(bobDetailSaved.body.saved, true);
  assert.equal(bobDetailSaved.body.saves_count, 1);

  const bobBoards = await api('GET', `/api/boards/user/${users.bob.id}`);
  const quickBoard = bobBoards.body.boards.find((b) => b.name === 'Quick saves');
  assert.ok(quickBoard);
  assert.equal(quickBoard.id, quickSave.body.boardId);
  assert.equal(quickBoard.pins_count, 1);
  assert.equal(quickBoard.cover_url, pins.likePin.image_url);

  const bobSaved = await api('GET', `/api/users/${users.bob.id}/saved?limit=5`, {
    token: users.bob.token,
  });
  assert.equal(bobSaved.status, 200);
  assert.equal(bobSaved.body.pins.length, 1);
  assert.equal(bobSaved.body.pins[0].id, pins.likePin.id);
  assert.equal(bobSaved.body.pins[0].board_id, quickSave.body.boardId);
  assert.equal(bobSaved.body.pins[0].board_name, 'Quick saves');
  assert.equal(bobSaved.body.pins[0].liked, true);
  assert.equal(bobSaved.body.pins[0].saved, true);

  const unlike = await api('POST', `/api/pins/${pins.likePin.id}/like`, {
    token: users.bob.token,
  });
  assert.equal(unlike.status, 200);
  assert.equal(unlike.body.message, 'Pin unliked');
  assert.equal(unlike.body.liked, false);
  assert.equal(unlike.body.likes_count, startCount);

  const unsave = await api('POST', `/api/pins/${pins.likePin.id}/save`, {
    token: users.bob.token,
    body: {},
  });
  assert.equal(unsave.status, 200);
  assert.deepEqual(unsave.body, { message: 'Pin unsaved', saved: false, boardId: null });

  // Quick save creates and reuses the same default board.
  const quick1 = await api('POST', `/api/pins/${pins.quickPin.id}/save`, {
    token: users.alice.token,
    body: {},
  });
  assert.equal(quick1.status, 200);
  assert.equal(quick1.body.message, 'Pin saved');
  assert.equal(typeof quick1.body.boardId, 'string');

  const quick2 = await api('POST', `/api/pins/${pins.quickPin.id}/save`, {
    token: users.alice.token,
    body: {},
  });
  assert.equal(quick2.status, 200);
  assert.deepEqual(quick2.body, { message: 'Pin unsaved', saved: false, boardId: null });

  const quick3 = await api('POST', `/api/pins/${pins.quickPin.id}/save`, {
    token: users.alice.token,
    body: {},
  });
  assert.equal(quick3.status, 200);
  assert.equal(quick3.body.boardId, quick1.body.boardId);
});

test('comments: list, create, permissions and ordering', async () => {
  const emptyComments = await api('GET', `/api/pins/${pins.commentPin.id}/comments`);
  assert.equal(emptyComments.status, 200);
  assert.deepEqual(emptyComments.body, { comments: [], enabled: true });

  const noAuth = await api('POST', `/api/pins/${pins.commentPin.id}/comments`, {
    body: { text: 'hello' },
  });
  assert.equal(noAuth.status, 401);

  const blank = await api('POST', `/api/pins/${pins.commentPin.id}/comments`, {
    token: users.bob.token,
    body: { text: '   ' },
  });
  assert.equal(blank.status, 400);
  assert.equal(blank.body.message, 'Comment cannot be empty');

  const tooLong = await api('POST', `/api/pins/${pins.commentPin.id}/comments`, {
    token: users.bob.token,
    body: { text: 'x'.repeat(501) },
  });
  assert.equal(tooLong.status, 400);
  assert.equal(tooLong.body.message, 'Comment must be 500 characters or fewer');

  const missingPin = await api('POST', `/api/pins/${crypto.randomUUID()}/comments`, {
    token: users.bob.token,
    body: { text: 'hello' },
  });
  assert.equal(missingPin.status, 404);
  assert.equal(missingPin.body.message, 'Pin not found');

  const comment1 = await api('POST', `/api/pins/${pins.commentPin.id}/comments`, {
    token: users.bob.token,
    body: { text: 'first comment' },
  });
  assert.equal(comment1.status, 201);
  assert.deepEqual(Object.keys(comment1.body).sort(), [
    'created_at',
    'id',
    'pin_id',
    'text',
    'updated_at',
    'user_id',
    'users',
  ]);
  assert.equal(comment1.body.users.id, users.bob.id);
  assert.equal(comment1.body.users.username, users.bob.username);
  assert.equal(comment1.body.text, 'first comment');

  const comment2 = await api('POST', `/api/pins/${pins.commentPin.id}/comments`, {
    token: users.carol.token,
    body: { text: 'second comment' },
  });
  assert.equal(comment2.status, 201);

  const listed = await api('GET', `/api/pins/${pins.commentPin.id}/comments`);
  assert.equal(listed.status, 200);
  assert.equal(listed.body.enabled, true);
  assert.equal(listed.body.comments.length, 2);
  assert.equal(listed.body.comments[0].id, comment1.body.id);
  assert.equal(listed.body.comments[1].id, comment2.body.id);
  assert.equal(listed.body.comments[0].users.id, users.bob.id);

  const detail = await api('GET', `/api/pins/${pins.commentPin.id}`);
  assert.equal(detail.body.comments_count, 2);

  // Carol is neither comment author nor pin owner -> forbidden.
  const forbiddenDelete = await api(
    'DELETE',
    `/api/pins/${pins.commentPin.id}/comments/${comment1.body.id}`,
    { token: users.carol.token }
  );
  assert.equal(forbiddenDelete.status, 403);
  assert.equal(forbiddenDelete.body.message, 'Not authorized to delete this comment');

  const badComment = await api(
    'DELETE',
    `/api/pins/${pins.commentPin.id}/comments/not-a-uuid`,
    { token: users.alice.token }
  );
  assert.equal(badComment.status, 404);
  assert.equal(badComment.body.message, 'Comment not found');

  // Author can delete own comment.
  const deleteOwn = await api(
    'DELETE',
    `/api/pins/${pins.commentPin.id}/comments/${comment1.body.id}`,
    { token: users.bob.token }
  );
  assert.equal(deleteOwn.status, 200);
  assert.deepEqual(deleteOwn.body, { message: 'Comment deleted' });

  // Pin owner can delete someone else's comment.
  const deleteAsPinOwner = await api(
    'DELETE',
    `/api/pins/${pins.commentPin.id}/comments/${comment2.body.id}`,
    { token: users.alice.token }
  );
  assert.equal(deleteAsPinOwner.status, 200);
  const listedAfter = await api('GET', `/api/pins/${pins.commentPin.id}/comments`);
  assert.deepEqual(listedAfter.body, { comments: [], enabled: true });
});

test('follow toggle updates profile, lists and following feed', async () => {
  const noAuth = await api('POST', `/api/users/${users.alice.id}/follow`);
  assert.equal(noAuth.status, 401);

  const selfFollow = await api('POST', `/api/users/${users.alice.id}/follow`, {
    token: users.alice.token,
  });
  assert.equal(selfFollow.status, 400);
  assert.equal(selfFollow.body.message, 'Cannot follow yourself');

  const missingFollow = await api('POST', `/api/users/${crypto.randomUUID()}/follow`, {
    token: users.bob.token,
  });
  assert.equal(missingFollow.status, 404);
  assert.equal(missingFollow.body.message, 'User not found');

  const follow = await api('POST', `/api/users/${users.alice.id}/follow`, {
    token: users.bob.token,
  });
  assert.equal(follow.status, 200);
  assert.deepEqual(follow.body, { message: 'User followed', following: true });

  const profile = await api('GET', `/api/users/${users.alice.id}`, {
    token: users.bob.token,
  });
  assert.equal(profile.body.is_following, true);

  const followers = await api('GET', `/api/users/${users.alice.id}/followers`);
  assert.equal(followers.status, 200);
  assert.ok(followers.body.users.some((u) => u.id === users.bob.id));

  const following = await api('GET', `/api/users/${users.bob.id}/following`);
  assert.equal(following.status, 200);
  assert.ok(following.body.users.some((u) => u.id === users.alice.id));

  const followingFeed = await api('GET', '/api/pins?limit=50&feed=following', {
    token: users.bob.token,
  });
  assert.equal(followingFeed.status, 200);
  assert.ok(followingFeed.body.pins.length > 0);
  assert.ok(followingFeed.body.pins.every((p) => p.user_id === users.alice.id));
  assert.ok(followingFeed.body.pins.some((p) => p.id === pins.likePin.id));

  const detailWithFollow = await api('GET', `/api/pins/${pins.likePin.id}`, {
    token: users.bob.token,
  });
  assert.equal(detailWithFollow.body.author_is_following, true);

  const unfollow = await api('POST', `/api/users/${users.alice.id}/follow`, {
    token: users.bob.token,
  });
  assert.equal(unfollow.status, 200);
  assert.deepEqual(unfollow.body, { message: 'User unfollowed', following: false });

  const profileAfter = await api('GET', `/api/users/${users.alice.id}`, {
    token: users.bob.token,
  });
  assert.equal(profileAfter.body.is_following, false);

  const followersAfter = await api('GET', `/api/users/${users.alice.id}/followers`);
  assert.ok(followersAfter.body.users.every((u) => u.id !== users.bob.id));
});

test('pin delete cascades likes/saves/comments and updates boards', async () => {
  const aliceBoards = await api('GET', `/api/boards/user/${users.alice.id}`, {
    token: users.alice.token,
  });
  const targetBoard = aliceBoards.body.boards.find((b) => b.name.startsWith('Public board'));
  assert.ok(targetBoard);

  const save = await api('POST', `/api/pins/${pins.cascadePin.id}/save`, {
    token: users.alice.token,
    body: { boardId: targetBoard.id },
  });
  assert.equal(save.status, 200);

  const like = await api('POST', `/api/pins/${pins.cascadePin.id}/like`, {
    token: users.bob.token,
  });
  assert.equal(like.status, 200);

  const comment = await api('POST', `/api/pins/${pins.cascadePin.id}/comments`, {
    token: users.bob.token,
    body: { text: 'cascade comment' },
  });
  assert.equal(comment.status, 201);

  const noAuthDelete = await api('DELETE', `/api/pins/${pins.cascadePin.id}`);
  assert.equal(noAuthDelete.status, 401);

  const wrongOwnerDelete = await api('DELETE', `/api/pins/${pins.cascadePin.id}`, {
    token: users.bob.token,
  });
  assert.equal(wrongOwnerDelete.status, 403);
  assert.equal(wrongOwnerDelete.body.message, 'Not authorized to delete this pin');

  const deletePin = await api('DELETE', `/api/pins/${pins.cascadePin.id}`, {
    token: users.alice.token,
  });
  assert.equal(deletePin.status, 200);
  assert.deepEqual(deletePin.body, { message: 'Pin deleted successfully' });

  const cascadeCounts = (
    await db.query(
      `SELECT
         (SELECT COUNT(*)::int FROM pin_likes WHERE pin_id = $1) AS likes,
         (SELECT COUNT(*)::int FROM pin_saves WHERE pin_id = $1) AS saves,
         (SELECT COUNT(*)::int FROM comments WHERE pin_id = $1) AS comments`,
      [pins.cascadePin.id]
    )
  ).rows[0];
  assert.deepEqual(cascadeCounts, { likes: 0, saves: 0, comments: 0 });

  const boardAfter = await api('GET', `/api/boards/${targetBoard.id}`);
  assert.equal(boardAfter.status, 200);
  assert.equal(boardAfter.body.board.pins_count, 0);
  assert.equal(boardAfter.body.board.cover_url, null);
  assert.deepEqual(boardAfter.body.pins, []);
});

test('board creation limit and invalid identifier error parity', async () => {
  await db.query(
    `INSERT INTO boards (user_id, name, description, is_private)
     SELECT $1, 'Seed board ' || g, '', false FROM generate_series(1, 100) g`,
    [users.dave.id]
  );
  const overLimit = await api('POST', '/api/boards', {
    token: users.dave.token,
    body: { name: `Over limit ${RUN_ID}` },
  });
  assert.equal(overLimit.status, 400);
  assert.equal(overLimit.body.message, 'You can create up to 100 boards');
  await db.query("DELETE FROM boards WHERE user_id = $1 AND name LIKE 'Seed board %'", [
    users.dave.id,
  ]);

  const cases = [
    ['GET', '/api/users/not-a-uuid', null, 404, 'User not found'],
    ['GET', `/api/users/${crypto.randomUUID()}`, null, 404, 'User not found'],
    ['GET', '/api/users/not-a-uuid/pins', null, 500, 'Failed to fetch user pins'],
    ['GET', '/api/users/not-a-uuid/followers', null, 500, 'Failed to fetch followers'],
    ['GET', '/api/users/not-a-uuid/following', null, 500, 'Failed to fetch following'],
    ['GET', `/api/users/00000000-0000-0000-0000-000000000000/followers`, null, 200, null],
    ['GET', '/api/boards/user/not-a-uuid', null, 404, 'User not found'],
    ['GET', '/api/boards/not-a-uuid', null, 500, 'Failed to fetch board'],
    ['GET', `/api/boards/${crypto.randomUUID()}`, null, 404, 'Board not found'],
    ['GET', '/api/pins/not-a-uuid', null, 404, 'Pin not found'],
    ['GET', '/api/pins/not-a-uuid/related', null, 404, 'Pin not found'],
    ['GET', '/api/pins/not-a-uuid/comments', null, 404, 'Pin not found'],
    ['GET', '/api/pins?exclude=not-a-uuid', null, 500, 'Failed to fetch pins'],
    ['GET', `/api/pins/${crypto.randomUUID()}`, null, 404, 'Pin not found'],
    ['PATCH', `/api/pins/${pins.bobPin.id}`, users.alice.token, 403, 'Not authorized to edit this pin'],
    ['DELETE', `/api/pins/${pins.bobPin.id}`, users.alice.token, 403, 'Not authorized to delete this pin'],
    ['PATCH', '/api/boards/not-a-uuid', users.alice.token, 404, 'Board not found'],
    ['DELETE', '/api/boards/not-a-uuid', users.alice.token, 404, 'Board not found'],
    ['POST', `/api/pins/${crypto.randomUUID()}/like`, users.bob.token, 404, 'Pin not found'],
    ['POST', `/api/pins/not-a-uuid/like`, users.bob.token, 404, 'Pin not found'],
    ['DELETE', `/api/pins/${pins.bobPin.id}/comments/not-a-uuid`, users.alice.token, 404, 'Comment not found'],
  ];

  for (const [method, route, token, status, message] of cases) {
    const result = await api(method, route, token ? { token } : {});
    assert.equal(result.status, status, `${method} ${route}`);
    if (message === null) {
      assert.deepEqual(result.body, { users: [] }, `${method} ${route}`);
    } else {
      assert.equal(result.body.message, message, `${method} ${route}`);
    }
  }

  const wrongSavedUser = await api('GET', `/api/users/${users.alice.id}/saved`, {
    token: users.bob.token,
  });
  assert.equal(wrongSavedUser.status, 403);
  assert.equal(wrongSavedUser.body.message, 'Not authorized');

  const wrongProfileEdit = await api('PATCH', `/api/users/${users.alice.id}`, {
    token: users.bob.token,
    body: { bio: 'no' },
  });
  assert.equal(wrongProfileEdit.status, 403);
});

// Windows cannot deliver POSIX signals to a child process; verify on POSIX platforms.
test(
  'graceful shutdown exits cleanly on SIGTERM',
  { skip: process.platform === 'win32' ? 'POSIX signals unavailable on Windows' : false },
  async () => {
    const port = await getFreePort();
    const extra = await startServer(port);
    assert.equal(extra.child.exitCode, null);
    const exitCode = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        extra.child.kill('SIGKILL');
        reject(new Error('Server did not exit after SIGTERM'));
      }, 5000);
      extra.child.once('exit', (code) => {
        clearTimeout(timer);
        resolve(code);
      });
      extra.child.kill('SIGTERM');
    });
    assert.equal(exitCode, 0);
    assert.match(extra.getOutput(), /SIGTERM received, shutting down/);
  }
);
