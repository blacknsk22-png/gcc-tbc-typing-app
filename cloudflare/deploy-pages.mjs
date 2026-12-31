import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const MIME_BY_EXT = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

function walkStaticFiles(rootDir, currentDir = rootDir, list = []) {
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === '.nojekyll') continue;
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      walkStaticFiles(rootDir, full, list);
    } else if (entry.isFile()) {
      const rel = '/' + path.relative(rootDir, full).split(path.sep).join('/');
      list.push({ rel, full });
    }
  }
  return list;
}

async function cfJson(bearer, endpoint, { method = 'GET', body, isForm = false } = {}) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${bearer}`,
      ...(!isForm && body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: isForm ? body : JSON.stringify(body) } : {})
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    const errMsg = (data.errors || []).map((e) => `${e.code}: ${e.message}`).join('; ') || res.statusText;
    throw new Error(`Cloudflare Pages API error (${res.status}): ${errMsg}`);
  }
  return data.result;
}

export async function deployCloudflarePages({ accountId, apiToken, projectName = 'surajnsk', dir }) {
  if (!accountId || !apiToken) throw new Error('Provide CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.');
  if (!dir || !fs.existsSync(dir)) throw new Error(`Static build directory not found: ${dir}`);

  // 1. Ensure Pages project exists
  const existing = await cfJson(apiToken, `/accounts/${accountId}/pages/projects`);
  if (!(existing || []).some((p) => p.name === projectName)) {
    await cfJson(apiToken, `/accounts/${accountId}/pages/projects`, {
      method: 'POST',
      body: { name: projectName, production_branch: 'main' }
    });
  }

  // 2. Get short-lived Direct Upload JWT
  const tokRes = await cfJson(apiToken, `/accounts/${accountId}/pages/projects/${projectName}/upload-token`);
  const jwt = tokRes.jwt;

  // 3. Prepare manifest & file hashes (32 lowercase hex chars)
  const files = walkStaticFiles(dir);
  const manifest = {};
  const byHash = new Map();
  for (const { rel, full } of files) {
    const buf = fs.readFileSync(full);
    const b64 = buf.toString('base64');
    const ext = path.extname(full).toLowerCase();
    const contentType = MIME_BY_EXT[ext] || 'application/octet-stream';
    const hash = crypto.createHash('sha256').update(b64 + ext).digest('hex').slice(0, 32);
    manifest[rel] = hash;
    if (!byHash.has(hash)) {
      byHash.set(hash, { key: hash, value: b64, metadata: { contentType }, base64: true });
    }
  }

  const allHashes = Array.from(byHash.keys());
  const missingHashes = await cfJson(jwt, '/pages/assets/check-missing', {
    method: 'POST',
    body: { hashes: allHashes }
  });

  if (Array.isArray(missingHashes) && missingHashes.length > 0) {
    const payload = missingHashes.map((h) => byHash.get(h)).filter(Boolean);
    await cfJson(jwt, '/pages/assets/upload', {
      method: 'POST',
      body: payload
    });
  }

  await cfJson(jwt, '/pages/assets/upsert-hashes', {
    method: 'POST',
    body: { hashes: allHashes }
  });

  // 4. Create production deployment
  const form = new FormData();
  form.append('manifest', JSON.stringify(manifest));
  form.append('branch', 'main');
  const deployRes = await cfJson(apiToken, `/accounts/${accountId}/pages/projects/${projectName}/deployments`, {
    method: 'POST',
    body: form,
    isForm: true
  });

  return {
    projectName,
    url: `https://${projectName}.pages.dev`,
    deploymentUrl: deployRes?.url || '',
    id: deployRes?.id || ''
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID || '';
  const apiToken = process.env.CLOUDFLARE_API_TOKEN || '';
  const projectName = process.env.CLOUDFLARE_PAGES_PROJECT || 'surajnsk';
  const dir = process.env.PAGES_DIR || path.join(process.env.TMPDIR || '/data/user/0/ai.antigem/files/usr/tmp', 'gcc-tbc-gh-pages');
  deployCloudflarePages({ accountId, apiToken, projectName, dir })
    .then((out) => console.log(JSON.stringify(out, null, 2)))
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
