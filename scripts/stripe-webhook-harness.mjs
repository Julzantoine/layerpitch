// scripts/stripe-webhook-harness.mjs — exécute le VRAI code de supabase/functions/stripe-webhook avec un faux Stripe, une
// fausse base en mémoire et un faux PDF. Aucune connexion, aucune clé, aucun paiement. La fonction tourne sur Deno : ici les
// imports sont remplacés et Node retire les types.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const SOURCE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'supabase', 'functions', 'stripe-webhook', 'index.ts');

// Base en mémoire : le strict nécessaire des appels supabase-js utilisés par le webhook.
export function fakeDb(tables = {}) {
  let seq = 0;
  const rowsOf = t => (tables[t] ||= []);
  function from(table) {
    const filters = [];
    let op = 'select', values = null, options = {}, wantRows = false, single = false;
    const run = () => {
      const match = r => filters.every(f => f(r));
      let data = [];
      if (op === 'select') data = rowsOf(table).filter(match);
      if (op === 'update') { data = rowsOf(table).filter(match); data.forEach(r => Object.assign(r, values)); }
      if (op === 'insert' || op === 'upsert') {
        const keys = options.onConflict ? options.onConflict.split(',') : [];
        const dup = keys.length && rowsOf(table).find(r => keys.every(k => r[k] === values[k]));
        if (!dup) { const row = { id: `${table}-${++seq}`, ...(table === 'album_payouts' ? { status: 'pending' } : {}), ...values }; rowsOf(table).push(row); data = [row]; }
      }
      if (single) return { data: data[0] || null, error: null };
      return { data: op === 'select' || wantRows ? data : null, error: null };
    };
    const api = {
      select() { wantRows = true; return api; },
      insert(v) { op = 'insert'; values = v; return api; },
      upsert(v, o = {}) { op = 'upsert'; values = v; options = o; return api; },
      update(v) { op = 'update'; values = v; return api; },
      eq(k, v) { filters.push(r => r[k] === v); return api; },
      neq(k, v) { filters.push(r => r[k] !== v); return api; },
      in(k, v) { filters.push(r => v.includes(r[k])); return api; },
      not() { return api; },
      limit() { return api; },
      or(expr) {
        const parts = expr.split(',').map(p => { const [k, o, ...rest] = p.split('.'); return { k, o, v: rest.join('.') }; });
        filters.push(r => parts.some(p => p.o === 'is' ? r[p.k] == null : r[p.k] === p.v));
        return api;
      },
      maybeSingle() { single = true; return api; },
      single() { single = true; return api; },
      then(res, rej) { return Promise.resolve().then(run).then(res, rej); },
    };
    return api;
  }
  let invoiceNumber = 0;
  const calls = [];
  return {
    tables,
    calls,
    from,
    rpc: async (name, args) => { calls.push({ name, args }); return { data: name.startsWith('next_') ? ++invoiceNumber : null, error: null }; },
    auth: { admin: { createUser: async () => ({ data: { user: { id: 'new-user' } }, error: null }) }, signInWithOtp: async () => ({}) },
  };
}

export async function loadWebhook({ db, stripe }) {
  const drawn = [];
  const env = { STRIPE_SECRET_KEY: 'faux', STRIPE_WEBHOOK_SECRET: 'faux', SUPABASE_URL: 'http://faux', SUPABASE_SERVICE_ROLE_KEY: 'faux', R2_ACCOUNT_ID: 'faux', R2_ACCESS_KEY_ID: 'faux', R2_SECRET_ACCESS_KEY: 'faux', R2_INVOICES_BUCKET: 'faux' };
  let handler;
  const key = '__webhookHarness' + Math.random().toString(36).slice(2);
  globalThis[key] = {
    Stripe: function () { return stripe; },
    createClient: () => db,
    PDFDocument: { create: async () => ({ addPage: () => ({ drawText: t => drawn.push(t) }), embedFont: async () => ({}), save: async () => new Uint8Array() }) },
    StandardFonts: {}, rgb: () => null,
    AwsClient: class { async fetch() { return { ok: true }; } },
    parseLookupKey: k => { const m = /^lp_(composer|studio)_([a-z]+)_(month|year)$/.exec(k || ''); return m ? { kind: m[1], code: m[2], interval: m[3] } : null; },
    SELF_SERVE: { composer: ['starter', 'pro'], studio: ['indie', 'aa'] },
    Deno: { env: { get: n => env[n] }, serve: h => { handler = h; } },
  };
  const code = fs.readFileSync(SOURCE, 'utf8').replace(/^import .*$/gm, '');
  const prelude = `const { Stripe, createClient, PDFDocument, StandardFonts, rgb, AwsClient, parseLookupKey, SELF_SERVE, Deno } = globalThis['${key}'];\n`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lp-webhook-'));
  const file = path.join(dir, 'webhook.mts');
  fs.writeFileSync(file, prelude + code);
  await import(pathToFileURL(file).href);
  fs.rmSync(dir, { recursive: true, force: true });
  const send = async event => {
    stripe.webhooks = { constructEventAsync: async () => event };
    const req = { headers: { get: () => 'signature' }, text: async () => '{}' };
    try { const res = await handler(req); return { status: res.status, body: await res.json() }; }
    catch (e) { return { status: 500, body: { error: e.message } }; } // Deno répond 500 : Stripe réessaie
  };
  return { send, drawn };
}
