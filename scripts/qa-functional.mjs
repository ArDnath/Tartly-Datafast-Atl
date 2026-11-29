#!/usr/bin/env node
/*
 * Tartly / RevenueLens — functional QA harness (runs against the local dev
 * server at APP_URL). Covers paywall, tracking, billing (context A),
 * analytics payment webhooks (context B), tenant isolation, CSRF and smoke.
 *
 * Usage:  node /tmp/opencode/qa-functional.mjs
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import 'dotenv/config';
import pg from 'pg';

const BASE = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
const DATABASE_URL = process.env.DATABASE_URL;
const results = [];

/**
 * This harness creates throwaway users, workspaces, websites, subscriptions
 * and payments. Refuse to point it at a real deployment unless the operator
 * explicitly overrides the guard.
 */
function assertLocalTarget() {
  const appHost = new URL(BASE).hostname;
  const dbHost = DATABASE_URL ? new URL(DATABASE_URL).hostname : 'missing';
  const local = hostname =>
    hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';

  if (process.env.QA_ALLOW_REMOTE === '1') return;
  if (!local(appHost) || !local(dbHost)) {
    throw new Error(
      `Refusing to run against ${appHost}/${dbHost}: this harness writes test data. ` +
        'Set QA_ALLOW_REMOTE=1 only if this is an isolated test environment.',
    );
  }
}

function record(id, status, detail) {
  results.push({ id, status, detail });
  const mark = status === 'PASS' ? '✅' : status === 'FAIL' ? '❌' : status === 'SKIP' ? '⏭️' : '⚠️ ';
  console.log(`${mark} [${status}] ${id}${detail ? ` — ${detail}` : ''}`);
}

function pass(id, detail) {
  record(id, 'PASS', detail);
}
function fail(id, detail) {
  record(id, 'FAIL', detail);
}
function blocked(id, detail) {
  record(id, 'BLOCKED', detail);
}

const cookies = { a: '', b: '' };
const runIpSeed = Date.now() % 65536;
const clientIp = {
  a: `10.${(runIpSeed >> 8) & 255}.${runIpSeed & 255}.1`,
  b: `10.${(runIpSeed >> 8) & 255}.${runIpSeed & 255}.2`,
};
let current = 'a';

function capture(setCookieValues, which = current) {
  const pairs = setCookieValues.map(v => v.split(';')[0]).filter(Boolean);
  if (pairs.length) cookies[which] = pairs.join('; ');
}

async function req(path, { method = 'GET', body, who, origin = BASE, extraHeaders = {} } = {}) {
  const useWho = who || current;
  const response = await fetch(`${BASE}${path}`, {
    method,
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent':
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Origin: origin,
      // Distinct local-only IPs avoid the 5/hour register limit between runs.
      'x-real-ip': clientIp[useWho] || clientIp.a,
      ...(cookies[useWho] ? { Cookie: cookies[useWho] } : {}),
      ...extraHeaders,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookie = response.headers.getSetCookie?.() || [];
  if (setCookie.length) capture(setCookie, useWho);
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, data, text, headers: response.headers };
}

function nowIso(ms = 0) {
  return new Date(Date.now() + ms).toISOString();
}

function dodoSign({ id, timestamp, payload, secret }) {
  const value = secret.trim().replace(/^whsec_/, '');
  let key;
  try {
    const decoded = Buffer.from(value, 'base64');
    key =
      decoded.length >= 16 &&
      decoded.toString('base64').replace(/=+$/, '') === value.replace(/=+$/, '')
        ? decoded
        : Buffer.from(value, 'utf8');
  } catch {
    key = Buffer.from(value, 'utf8');
  }
  return crypto.createHmac('sha256', key).update(`${id}.${timestamp}.${payload}`).digest('base64');
}

function signHeaders(payload, secret, id = `evt_${crypto.randomUUID()}`) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  return {
    'webhook-id': id,
    'webhook-timestamp': timestamp,
    'webhook-signature': `v1,${dodoSign({ id, timestamp, payload, secret })}`,
  };
}

async function register(who, username) {
  current = who;
  const res = await req('/api/auth/register', {
    method: 'POST',
    body: { username, password: 'QaPassword123!', workspaceName: `QA ${who}` },
  });
  if (res.status !== 200 && res.status !== 201) {
    throw new Error(`register ${who} -> ${res.status} ${res.text.slice(0, 300)}`);
  }
  return res.data;
}

async function onboardingWebsite(domain) {
  const res = await req('/api/onboarding/website', { method: 'POST', body: { domain } });
  if (res.status !== 200 && res.status !== 201) {
    throw new Error(`onboarding -> ${res.status} ${res.text.slice(0, 300)}`);
  }
  return res.data;
}

async function send(websiteId, overrides = {}, who) {
  const suffix = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  return req('/api/send', {
    method: 'POST',
    who,
    body: {
      type: 'event',
      payload: {
        website: websiteId,
        hostname: 'qa.example.com',
        url: `https://qa.example.com/pricing?utm_source=qa&utm_medium=script&utm_campaign=${suffix}`,
        referrer: 'https://www.google.com/search?q=qa+functional',
        title: 'QA Functional',
        language: 'en-US',
        screen: '1920x1080',
        visitorId: `qa-visitor-${suffix}`,
        sessionId: `qa-session-${suffix}`,
        ...overrides,
      },
    },
  });
}

async function stats(websiteId, who) {
  const endAt = Date.now();
  const startAt = endAt - 24 * 60 * 60 * 1000;
  return req(
    `/api/websites/${websiteId}/stats?startAt=${startAt}&endAt=${endAt}&unit=day&timezone=UTC`,
    { who },
  );
}

async function access(workspaceId, who) {
  return req(`/api/billing/access?workspaceId=${workspaceId}`, { who });
}

async function db(fn) {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/* ------------------------------------------------------------------ */

let websiteA;
let workspaceA;
let workspaceB;

const t0 = Date.now();
assertLocalTarget();

try {
  /* 1. SMOKE + AUTH ------------------------------------------------- */
  try {
    const reg = await register('a', `qa-a-${t0}@example.com`);
    if (!reg?.user?.id) throw new Error('no user in register response');
    pass('SMOKE-01 register creates a session and user', `user=${reg.user.id}`);
  } catch (error) {
    fail('SMOKE-01 register creates a session and user', error.message);
  }

  try {
    const login = await req('/api/auth/login', {
      method: 'POST',
      who: 'a',
      body: { username: `qa-a-${t0}@example.com`, password: 'WrongPassword123!' },
    });
    if (login.status >= 400) pass('AUTH-01 wrong password is rejected', `status=${login.status}`);
    else fail('AUTH-01 wrong password is rejected', `status=${login.status}`);
  } catch (error) {
    fail('AUTH-01 wrong password is rejected', error.message);
  }

  try {
    const site = await onboardingWebsite(`qa-${t0}.example.com`);
    websiteA = site.website.id;
    workspaceA = site.workspace.id;
    pass('SMOKE-02 onboarding creates workspace + website', `website=${websiteA}`);
  } catch (error) {
    fail('SMOKE-02 onboarding creates workspace + website', error.message);
  }

  if (!websiteA || !workspaceA) {
    blocked('DEPENDENT TESTS', 'setup failed; skipping tracking, billing and isolation checks');
  } else {
    /* 2. PAYWALL ------------------------------------------------------ */
    try {
      const res = await access(workspaceA, 'a');
      if (res.status === 200 && res.data.requiresPayment === true && res.data.paid === false) {
        pass('PAYWALL-01 fresh workspace requires payment', `configured=${res.data.configured}`);
      } else {
        fail('PAYWALL-01 fresh workspace requires payment', JSON.stringify(res.data).slice(0, 300));
      }
    } catch (error) {
      fail('PAYWALL-01 fresh workspace requires payment', error.message);
    }

    try {
      const res = await send(websiteA, {}, 'a');
      if (res.data?.ok === false && res.data.reason === 'subscription_required') {
        pass('PAYWALL-02 collector rejects billable events before payment', res.text);
      } else {
        fail(
          'PAYWALL-02 collector rejects billable events before payment',
          res.text?.slice(0, 300),
        );
      }
    } catch (error) {
      fail('PAYWALL-02 collector rejects billable events before payment', error.message);
    }

    try {
      const res = await stats(websiteA, 'a');
      if (res.status === 200 && Number(res.data.pageviews) === 0) {
        pass('PAYWALL-03 dashboard still readable while locked (0 pageviews)');
      } else {
        fail(
          'PAYWALL-03 dashboard still readable while locked (0 pageviews)',
          `status=${res.status} pv=${res.data?.pageviews}`,
        );
      }
    } catch (error) {
      fail('PAYWALL-03 dashboard still readable while locked', error.message);
    }

    /* 3. CHECKOUT (real Dodo test-mode API) --------------------------- */
    try {
      const res = await req('/api/billing/checkout', {
        method: 'POST',
        who: 'a',
        body: { workspaceId: workspaceA, planId: 'starter', interval: 'monthly', tierIndex: 0 },
      });
      if (res.status === 200 && res.data?.url) {
        pass(
          'MONEY-01 checkout session created at Dodo (test mode)',
          `${new URL(res.data.url).host}`,
        );
      } else if (
        res.status === 503 ||
        res.data?.error?.code === 'IP_ADDRESS_NOT_ALLOWED' ||
        res.data?.error?.code === 'billing-provider-unavailable'
      ) {
        // Provider credentials and network policy are human-owned. Do not
        // report a product failure when Dodo rejects the caller's IP or is down.
        blocked('MONEY-01 checkout session created at Dodo (test mode)', res.text?.slice(0, 200));
      } else {
        fail(
          'MONEY-01 checkout session created at Dodo (test mode)',
          `status=${res.status} ${res.text?.slice(0, 300)}`,
        );
      }
    } catch (error) {
      blocked('MONEY-01 checkout session created at Dodo (test mode)', error.message);
    }

    /* 4. WEBHOOK FORGERY --------------------------------------------- */
    try {
      current = 'b';
      const regB = await register('b', `qa-b-${t0}@example.com`);
      if (!regB?.user?.id) throw new Error('register b failed');
      const siteB = await onboardingWebsite(`qa-b-${t0}.example.com`);
      workspaceB = siteB.workspace.id;

      const payload = JSON.stringify({
        type: 'subscription.active',
        data: {
          subscription_id: `sub_forged_${t0}`,
          status: 'active',
          customer: { customer_id: `cus_${t0}`, email: `qa-b-${t0}@example.com` },
          metadata: { workspaceId: workspaceB },
        },
      });
      const headers = signHeaders(payload, 'whsec_forged_secret_value_1234');
      const res = await req('/api/billing/webhook/dodo', {
        method: 'POST',
        who: 'b',
        body: JSON.parse(payload),
        extraHeaders: headers,
      });
      const after = await access(workspaceB, 'b');
      if (res.status >= 400 && after.data?.requiresPayment === true) {
        pass(
          'MONEY-02 forged webhook signature is rejected and grants nothing',
          `status=${res.status}`,
        );
      } else {
        fail(
          'MONEY-02 forged webhook signature is rejected and grants nothing',
          `status=${res.status} requiresPayment=${after.data?.requiresPayment}`,
        );
      }
    } catch (error) {
      fail('MONEY-02 forged webhook signature is rejected and grants nothing', error.message);
    }

    /* 5. WEBHOOK PAYMENT CONFIRMATION (real platform secret) ----------- */
    const platformSecret = process.env.DODO_PAYMENTS_WEBHOOK_SECRET;
    const starterProductId = process.env.DODO_STARTER_PRODUCT_ID;

    if (!platformSecret) {
      blocked(
        'MONEY-03 authorisation alone does not unlock the workspace',
        'DODO_PAYMENTS_WEBHOOK_SECRET missing',
      );
      blocked(
        'MONEY-03b payment.succeeded unlocks the workspace',
        'DODO_PAYMENTS_WEBHOOK_SECRET missing',
      );
    } else {
      const authId = `evt_qa_auth_${t0}`;
      const authPayload = JSON.stringify({
        type: 'subscription.active',
        timestamp: nowIso(-60_000),
        data: {
          subscription_id: `sub_qa_${t0}`,
          status: 'active',
          customer: { customer_id: `cus_qa_${t0}`, email: `qa-a-${t0}@example.com` },
          product_id: starterProductId,
          currency: 'USD',
          recurring_pre_tax_amount: 799,
          previous_billing_date: nowIso(-86_400_000),
          next_billing_date: nowIso(30 * 86_400_000),
          created_at: nowIso(-86_400_000),
          metadata: { workspaceId: workspaceA, planId: 'starter', interval: 'monthly' },
        },
      });
      const authHeaders = signHeaders(authPayload, platformSecret, authId);
      const subscriptionId = `sub_qa_${t0}`;

      try {
        const res = await req('/api/billing/webhook/dodo', {
          method: 'POST',
          who: 'a',
          body: JSON.parse(authPayload),
          extraHeaders: authHeaders,
        });
        const after = await access(workspaceA, 'a');
        if (
          res.status === 200 &&
          after.data?.requiresPayment === true &&
          after.data?.paid === false
        ) {
          pass(
            'MONEY-03 authorisation alone does not unlock the workspace',
            `planId=${after.data.planId} status=${res.data.status}`,
          );
        } else {
          fail(
            'MONEY-03 authorisation alone does not unlock the workspace',
            `status=${res.status} ${res.text?.slice(0, 300)} requiresPayment=${after.data?.requiresPayment}`,
          );
        }
      } catch (error) {
        fail('MONEY-03 authorisation alone does not unlock the workspace', error.message);
      }

      const paymentId = `evt_qa_paid_${t0}`;
      const paymentTime = nowIso();
      const paymentPayload = JSON.stringify({
        type: 'payment.succeeded',
        timestamp: paymentTime,
        data: {
          payment_id: `pay_qa_${t0}`,
          subscription_id: subscriptionId,
          total_amount: 799,
          currency: 'USD',
          created_at: paymentTime,
          status: 'succeeded',
          invoice_id: `inv_qa_${t0}`,
          metadata: { workspaceId: workspaceA },
        },
      });
      const paymentHeaders = signHeaders(paymentPayload, platformSecret, paymentId);

      try {
        const res = await req('/api/billing/webhook/dodo', {
          method: 'POST',
          who: 'a',
          body: JSON.parse(paymentPayload),
          extraHeaders: paymentHeaders,
        });
        const after = await access(workspaceA, 'a');
        if (
          res.status === 200 &&
          after.data?.requiresPayment === false &&
          after.data?.paid === true
        ) {
          pass(
            'MONEY-03b payment.succeeded unlocks the workspace',
            `planId=${after.data.planId} status=${res.data.status}`,
          );
        } else {
          fail(
            'MONEY-03b payment.succeeded unlocks the workspace',
            `status=${res.status} ${res.text?.slice(0, 300)} requiresPayment=${after.data?.requiresPayment}`,
          );
        }
      } catch (error) {
        fail('MONEY-03b payment.succeeded unlocks the workspace', error.message);
      }

      // replay the authorisation event; the payment event has a different id
      try {
        const res = await req('/api/billing/webhook/dodo', {
          method: 'POST',
          who: 'a',
          body: JSON.parse(authPayload),
          extraHeaders: authHeaders,
        });
        const rows = await db(c =>
          c.query('select count(*)::int as n from billing_event where provider_event_id = $1', [
            authId,
          ]),
        );
        if (res.status === 200 && res.data.status === 'duplicate' && rows.rows[0].n === 1) {
          pass(
            'MONEY-04 replayed webhook is idempotent',
            'one billing_event row, status=duplicate',
          );
        } else {
          fail(
            'MONEY-04 replayed webhook is idempotent',
            `status=${res.status} body=${res.text?.slice(0, 200)} rows=${rows.rows[0].n}`,
          );
        }
      } catch (error) {
        fail('MONEY-04 replayed webhook is idempotent', error.message);
      }
    }

    /* 6. TRACKING AFTER UNLOCK ---------------------------------------- */
    try {
      const res = await send(websiteA, {}, 'a');
      if (res.status === 200 && res.data?.ok !== false && res.data?.cache) {
        pass('TRACK-01 collector accepts a billable event after payment', 'cache token issued');
      } else {
        fail('TRACK-01 collector accepts a billable event after payment', res.text?.slice(0, 300));
      }
    } catch (error) {
      fail('TRACK-01 collector accepts a billable event after payment', error.message);
    }

    try {
      await new Promise(r => setTimeout(r, 800));
      const res = await stats(websiteA, 'a');
      if (res.status === 200 && Number(res.data.pageviews) >= 1) {
        pass(
          'TRACK-02 stats query returns the ingested event',
          `pageviews=${res.data.pageviews} visitors=${res.data.visitors} visits=${res.data.visits}`,
        );
      } else {
        fail(
          'TRACK-02 stats query returns the ingested event',
          `status=${res.status} pv=${res.data?.pageviews}`,
        );
      }
    } catch (error) {
      fail('TRACK-02 stats query returns the ingested event', error.message);
    }

    // idempotency
    try {
      const eventId = `qa-event-${t0}`;
      const before = await db(c =>
        c.query(
          'select events_count::int as n from usage_period where workspace_id = $1 order by period_start desc limit 1',
          [workspaceA],
        ),
      );
      const first = await send(websiteA, { eventId }, 'a');
      const second = await send(websiteA, { eventId }, 'a');
      const after = await db(c =>
        c.query(
          'select events_count::int as n from usage_period where workspace_id = $1 order by period_start desc limit 1',
          [workspaceA],
        ),
      );
      const delta = after.rows[0].n - before.rows[0].n;
      if (second.data?.duplicate === true && delta === 1) {
        pass('TRACK-03 duplicate event is idempotent (1 row, 1 usage slot)', `delta=${delta}`);
      } else {
        fail(
          'TRACK-03 duplicate event is idempotent (1 row, 1 usage slot)',
          `first=${first.text?.slice(0, 120)} second=${second.text?.slice(0, 120)} delta=${delta}`,
        );
      }
    } catch (error) {
      fail('TRACK-03 duplicate event is idempotent (1 row, 1 usage slot)', error.message);
    }

    // install status
    try {
      const res = await req(
        `/api/websites/install-status?workspaceId=${encodeURIComponent(workspaceA)}`,
        { who: 'a' },
      );
      const item = (res.data?.data || []).find(i => i.id === websiteA);
      if (item?.connected === true) pass('TRACK-04 install status flips to connected');
      else fail('TRACK-04 install status flips to connected', JSON.stringify(item));
    } catch (error) {
      fail('TRACK-04 install status flips to connected', error.message);
    }

    /* 7. USAGE LIMIT PAYWALL ------------------------------------------ */
    try {
      await db(c =>
        c.query('update usage_period set events_count = 100000000 where workspace_id = $1', [
          workspaceA,
        ]),
      );
      const res = await send(websiteA, {}, 'a');
      if (res.data?.ok === false && res.data.reason === 'usage_limit_reached') {
        pass(
          'LIMIT-01 collector enforces the plan allowance',
          `limit=${res.data.limit} used=${res.data.used}`,
        );
      } else {
        fail('LIMIT-01 collector enforces the plan allowance', res.text?.slice(0, 300));
      }
    } catch (error) {
      fail('LIMIT-01 collector enforces the plan allowance', error.message);
    }

    try {
      await db(c =>
        c.query('update usage_period set events_count = 0 where workspace_id = $1', [workspaceA]),
      );
      const res = await send(websiteA, {}, 'a');
      if (res.data?.ok !== false && res.status === 200)
        pass('LIMIT-02 ingestion resumes after the counter is freed');
      else fail('LIMIT-02 ingestion resumes after the counter is freed', res.text?.slice(0, 300));
    } catch (error) {
      fail('LIMIT-02 ingestion resumes after the counter is freed', error.message);
    }

    /* 8. TENANT ISOLATION --------------------------------------------- */
    try {
      const res = await stats(websiteA, 'b');
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        pass('ISO-01 cross-workspace stats read is rejected', `status=${res.status}`);
      } else {
        fail(
          'ISO-01 cross-workspace stats read is rejected',
          `status=${res.status} ${res.text?.slice(0, 200)}`,
        );
      }
    } catch (error) {
      fail('ISO-01 cross-workspace stats read is rejected', error.message);
    }

    try {
      const res = await access(workspaceA, 'b');
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        pass('ISO-02 cross-workspace billing read is rejected', `status=${res.status}`);
      } else {
        fail(
          'ISO-02 cross-workspace billing read is rejected',
          `status=${res.status} ${res.text?.slice(0, 200)}`,
        );
      }
    } catch (error) {
      fail('ISO-02 cross-workspace billing read is rejected', error.message);
    }

    try {
      const res = await req(`/api/websites/${websiteA}/payment-provider-connections`, {
        method: 'POST',
        who: 'b',
        body: { providerName: 'dodo' },
      });
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        pass('ISO-03 cross-workspace integration write is rejected', `status=${res.status}`);
      } else {
        fail(
          'ISO-03 cross-workspace integration write is rejected',
          `status=${res.status} ${res.text?.slice(0, 200)}`,
        );
      }
    } catch (error) {
      fail('ISO-03 cross-workspace integration write is rejected', error.message);
    }

    try {
      const res = await req('/api/billing/checkout', {
        method: 'POST',
        who: 'b',
        body: { workspaceId: workspaceA, planId: 'pro', interval: 'monthly', tierIndex: 0 },
      });
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        pass('ISO-04 cross-workspace checkout start is rejected', `status=${res.status}`);
      } else {
        fail(
          'ISO-04 cross-workspace checkout start is rejected',
          `status=${res.status} ${res.text?.slice(0, 200)}`,
        );
      }
    } catch (error) {
      fail('ISO-04 cross-workspace checkout start is rejected', error.message);
    }

    try {
      const res = await req('/api/billing/checkout', {
        method: 'POST',
        who: 'b',
        origin: 'https://evil.example',
        body: { workspaceId: workspaceB, planId: 'starter', interval: 'monthly', tierIndex: 0 },
      });
      if (res.status >= 400 && res.status < 500) {
        pass('SEC-01 cross-origin state-changing request is rejected', `status=${res.status}`);
      } else {
        fail('SEC-01 cross-origin state-changing request is rejected', `status=${res.status}`);
      }
    } catch (error) {
      fail('SEC-01 cross-origin state-changing request is rejected', error.message);
    }

    /* 9. CONTEXT SEPARATION (A vs B webhooks) -------------------------- */
    try {
      const payload = JSON.stringify({
        type: 'payment.succeeded',
        data: { payment_id: 'pay_x', total_amount: 100, currency: 'USD' },
      });
      const headers = signHeaders(payload, platformSecret || 'whsec_whatever', `evt_ctx_${t0}`);
      const res = await req(`/api/payments/dodo/${websiteA}/webhook`, {
        method: 'POST',
        who: 'a',
        body: JSON.parse(payload),
        extraHeaders: headers,
      });
      if (res.status === 401)
        pass(
          'SEC-02 platform billing secret is rejected on the analytics webhook',
          `status=${res.status}`,
        );
      else
        fail(
          'SEC-02 platform billing secret is rejected on the analytics webhook',
          `status=${res.status} ${res.text?.slice(0, 200)}`,
        );
    } catch (error) {
      fail('SEC-02 platform billing secret is rejected on the analytics webhook', error.message);
    }

    try {
      const res = await req(`/api/payments/dodo/${websiteA}/webhook`, {
        method: 'POST',
        who: 'a',
        body: { type: 'payment.succeeded', data: {} },
      });
      if (res.status === 401)
        pass('SEC-03 unsigned analytics webhook is rejected', `status=${res.status}`);
      else
        fail(
          'SEC-03 unsigned analytics webhook is rejected',
          `status=${res.status} ${res.text?.slice(0, 200)}`,
        );
    } catch (error) {
      fail('SEC-03 unsigned analytics webhook is rejected', error.message);
    }

    /* 10. ANALYTICS PAYMENT WEBHOOK → REVENUE (context B) ------------- */
    try {
      const secretFile = '/tmp/opencode/qa-analytics-secret.txt';
      execFileSync(
        'npx',
        [
          'tsx',
          '/home/ariyaman/Dev/fight/efforts/revenuelens/scripts/qa-create-connection.ts',
          websiteA,
          secretFile,
        ],
        {
          stdio: 'pipe',
          timeout: 120_000,
        },
      );
      const analyticsSecret = fs.readFileSync(secretFile, 'utf8').trim();
      const paymentPayload = JSON.stringify({
        type: 'payment.succeeded',
        business_id: 'biz_qa',
        data: {
          payment_id: `pay_qa_${t0}`,
          checkout_session_id: `cs_qa_${t0}`,
          status: 'succeeded',
          total_amount: 4900,
          currency: 'USD',
          created_at: nowIso(),
          metadata: {},
          customer: { customer_id: `cus_qa_${t0}`, email: 'buyer@example.com' },
        },
      });
      const headers = signHeaders(paymentPayload, analyticsSecret, `evt_analytics_${t0}`);
      const res = await req(`/api/payments/dodo/${websiteA}/webhook`, {
        method: 'POST',
        who: 'a',
        body: JSON.parse(paymentPayload),
        extraHeaders: headers,
      });
      const rows = await db(c =>
        c.query(
          'select payment_id, amount, currency from payment where website_id = $1 and provider_name = $2',
          [websiteA, 'dodo'],
        ),
      );
      if (res.status === 200 && rows.rows.length >= 1) {
        pass(
          'PAY-01 signed customer webhook records a payment',
          `${rows.rows.length} payment row(s), amount=${rows.rows[0].amount} ${rows.rows[0].currency}`,
        );
      } else {
        fail(
          'PAY-01 signed customer webhook records a payment',
          `status=${res.status} ${res.text?.slice(0, 300)} rows=${rows.rows.length}`,
        );
      }
    } catch (error) {
      fail('PAY-01 signed customer webhook records a payment', error.message);
    }

    try {
      const startAt = Date.now() - 24 * 3600_000;
      const endAt = Date.now();
      const res = await req(
        `/api/websites/${websiteA}/revenue-attribution?startAt=${startAt}&endAt=${endAt}`,
        { who: 'a' },
      );
      if (res.status === 200) {
        pass('PAY-02 revenue attribution report responds', res.text?.slice(0, 200));
      } else {
        fail(
          'PAY-02 revenue attribution report responds',
          `status=${res.status} ${res.text?.slice(0, 300)}`,
        );
      }
    } catch (error) {
      fail('PAY-02 revenue attribution report responds', error.message);
    }
  }

  /* 11. STATIC / UI SMOKE -------------------------------------------- */
  for (const path of ['/', '/pricing', '/login', '/signup', '/docs', '/app']) {
    try {
      const res = await fetch(`${BASE}${path}`, { redirect: 'manual' });
      const ok = res.status >= 200 && res.status < 400;
      if (ok) pass(`PAGE-01 ${path} responds`, `status=${res.status}`);
      else fail(`PAGE-01 ${path} responds`, `status=${res.status}`);
    } catch (error) {
      fail(`PAGE-01 ${path} responds`, error.message);
    }
  }
} catch (error) {
  fail('HARNESS', error.message);
}

const counts = {};
for (const r of results) counts[r.status] = (counts[r.status] || 0) + 1;
console.log('\n=== SUMMARY ===');
console.log(JSON.stringify(counts, null, 2));
const failed = results.filter(r => r.status === 'FAIL');
if (failed.length) {
  console.log('\nFailures:');
  for (const f of failed) console.log(` - ${f.id}: ${f.detail}`);
}
process.exit(failed.length ? 1 : 0);
