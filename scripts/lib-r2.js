// scripts/lib-r2.js — lecture et effacement R2 (signature AWS v4 a la main, sans dependance) pour les scripts d'entretien.
const crypto = require('crypto');

const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

async function listBucket(env, bucket) {
  const host = `${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
  const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
  const out = [];
  let token = null;
  do {
    const params = { 'list-type': '2', ...(token ? { 'continuation-token': token } : {}) };
    const query = Object.keys(params).sort().map((k) => enc(k) + '=' + enc(params[k])).join('&');
    const amz = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
    const day = amz.slice(0, 8), empty = sha(''), scope = `${day}/auto/s3/aws4_request`;
    const canonical = `GET\n/${bucket}\n${query}\nhost:${host}\nx-amz-content-sha256:${empty}\nx-amz-date:${amz}\n\nhost;x-amz-content-sha256;x-amz-date\n${empty}`;
    const key = hmac(hmac(hmac(hmac('AWS4' + env.R2_SECRET_ACCESS_KEY, day), 'auto'), 's3'), 'aws4_request');
    const signature = hmac(key, `AWS4-HMAC-SHA256\n${amz}\n${scope}\n${sha(canonical)}`).toString('hex');
    const res = await fetch(`https://${host}/${bucket}?${query}`, { headers: {
      'x-amz-content-sha256': empty, 'x-amz-date': amz,
      Authorization: `AWS4-HMAC-SHA256 Credential=${env.R2_ACCESS_KEY_ID}/${scope}, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=${signature}`,
    } });
    if (!res.ok) throw new Error(`lecture du seau ${bucket} refusée (${res.status})`);
    const xml = await res.text();
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      out.push({ path: unxml(m[1].match(/<Key>([^<]*)<\/Key>/)[1]), size: Number(m[1].match(/<Size>(\d+)<\/Size>/)[1]), modified: ((m[1].match(/<LastModified>([^<]*)</) || [])[1]) || null });
    }
    const next = xml.match(/<NextContinuationToken>([^<]+)</);
    token = next ? next[1] : null;
  } while (token);
  return out;
}

async function deleteObject(env, bucket, path) {
  const host = `${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
  const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
  const uri = `/${bucket}/${path.split('/').map(enc).join('/')}`;
  const amz = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = amz.slice(0, 8), empty = sha(''), scope = `${day}/auto/s3/aws4_request`;
  const canonical = `DELETE\n${uri}\n\nhost:${host}\nx-amz-content-sha256:${empty}\nx-amz-date:${amz}\n\nhost;x-amz-content-sha256;x-amz-date\n${empty}`;
  const key = hmac(hmac(hmac(hmac('AWS4' + env.R2_SECRET_ACCESS_KEY, day), 'auto'), 's3'), 'aws4_request');
  const signature = hmac(key, `AWS4-HMAC-SHA256\n${amz}\n${scope}\n${sha(canonical)}`).toString('hex');
  const res = await fetch(`https://${host}${uri}`, { method: 'DELETE', headers: { 'x-amz-content-sha256': empty, 'x-amz-date': amz,
    Authorization: `AWS4-HMAC-SHA256 Credential=${env.R2_ACCESS_KEY_ID}/${scope}, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=${signature}` } });
  if (!res.ok && res.status !== 404) throw new Error(`effacement refuse (${res.status}) : ${path}`);
}
module.exports = { listBucket, deleteObject };
