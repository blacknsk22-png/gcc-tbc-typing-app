import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');

async function cfApi(token, endpoint, { method = 'GET', body, headers = {}, isForm = false } = {}) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(!isForm && body ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    ...(body ? { body: isForm ? body : JSON.stringify(body) } : {})
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    const errMsg = (data.errors || []).map((e) => `${e.code}: ${e.message}`).join('; ') || res.statusText;
    throw new Error(`Cloudflare API error (${res.status}): ${errMsg}`);
  }
  return data.result;
}

export async function deployCloudflareWorker({ accountId, apiToken, adminDefaultPassword = 'Surajnsk' }) {
  if (!accountId || !apiToken) {
    throw new Error('Provide CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.');
  }

  // 1. Find or create D1 database "gcc-tbc-typing-db"
  const dbs = await cfApi(apiToken, `/accounts/${accountId}/d1/database`);
  let db = (dbs || []).find((d) => d.name === 'gcc-tbc-typing-db');
  if (!db) {
    db = await cfApi(apiToken, `/accounts/${accountId}/d1/database`, {
      method: 'POST',
      body: { name: 'gcc-tbc-typing-db' }
    });
  }
  const dbId = db.uuid;

  // Update wrangler.toml locally with real DB UUID
  const tomlPath = path.join(__dirname, 'wrangler.toml');
  if (fs.existsSync(tomlPath)) {
    const toml = fs.readFileSync(tomlPath, 'utf8').replace(/database_id\s*=\s*"[^"]*"/, `database_id = "${dbId}"`);
    fs.writeFileSync(tomlPath, toml);
  }

  // 2. Apply schema.sql on remote D1 database
  const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  const statements = schemaSql
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const sql of statements) {
    await cfApi(apiToken, `/accounts/${accountId}/d1/database/${dbId}/query`, {
      method: 'POST',
      body: { sql: `${sql};` }
    });
  }

  // 3. Upload multi-module ESM Worker via multipart FormData
  const workerSrc = fs
    .readFileSync(path.join(__dirname, 'worker.js'), 'utf8')
    .replace("'../src/diff.js'", "'./src/diff.js'")
    .replace("'../src/seed.js'", "'./src/seed.js'")
    .replace("'../src/email-data.js'", "'./src/email-data.js'");
  const diffSrc = fs.readFileSync(path.join(APP_ROOT, 'src/diff.js'), 'utf8');
  const seedSrc = fs.readFileSync(path.join(APP_ROOT, 'src/seed.js'), 'utf8');
  const emailDataSrc = fs.readFileSync(path.join(APP_ROOT, 'src/email-data.js'), 'utf8');

  const metadata = {
    main_module: 'worker.js',
    compatibility_date: '2025-12-01',
    bindings: [
      { type: 'd1', name: 'DB', id: dbId },
      { type: 'plain_text', name: 'ADMIN_DEFAULT_PASSWORD', text: adminDefaultPassword }
    ]
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }), 'metadata.json');
  form.append('worker.js', new Blob([workerSrc], { type: 'application/javascript+module' }), 'worker.js');
  form.append('src/diff.js', new Blob([diffSrc], { type: 'application/javascript+module' }), 'src/diff.js');
  form.append('src/seed.js', new Blob([seedSrc], { type: 'application/javascript+module' }), 'src/seed.js');
  form.append('src/email-data.js', new Blob([emailDataSrc], { type: 'application/javascript+module' }), 'src/email-data.js');

  await cfApi(apiToken, `/accounts/${accountId}/workers/scripts/gcc-tbc-typing-api`, {
    method: 'PUT',
    body: form,
    isForm: true
  });

  // 4. Ensure workers.dev account subdomain exists, enable route, & fetch public URL
  let sub = null;
  try {
    sub = await cfApi(apiToken, `/accounts/${accountId}/workers/subdomain`);
  } catch {
    const candidate = `gcctbc-suraj-${accountId.slice(0, 6).toLowerCase()}`;
    sub = await cfApi(apiToken, `/accounts/${accountId}/workers/subdomain`, {
      method: 'PUT',
      body: { subdomain: candidate }
    });
  }
  await cfApi(apiToken, `/accounts/${accountId}/workers/scripts/gcc-tbc-typing-api/subdomain`, {
    method: 'POST',
    body: { enabled: true }
  });
  const apiUrl = `https://gcc-tbc-typing-api.${sub.subdomain}.workers.dev`;
  return { dbId, apiUrl };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID || process.argv[2] || '';
  const apiToken = process.env.CLOUDFLARE_API_TOKEN || process.argv[3] || '';
  deployCloudflareWorker({ accountId, apiToken })
    .then((out) => {
      console.log(JSON.stringify(out, null, 2));
    })
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
