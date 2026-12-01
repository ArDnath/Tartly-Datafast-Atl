/**
 * OpenNext Cloudflare adapter config — used in phase CF-2, when the full
 * Next.js app runs on Workers.
 *
 * Created now so the foundation is complete and `opennextjs-cloudflare build`
 * has everything it needs; it has no effect on the CF-0 slice, which is served
 * by cf/worker.ts.
 *
 * Reference: https://opennext.js.org/cloudflare/get-started (verified
 * 2026-12-02 — all Next.js 16 minor/patch versions are supported, which covers
 * this app's next@16.4.6).
 */
import { defineCloudflareConfig } from '@opennextjs/cloudflare';
import r2IncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache';

export default defineCloudflareConfig({
  // R2-backed ISR cache. Requires the NEXT_INC_CACHE_R2_BUCKET binding, which
  // is declared (commented) in wrangler.jsonc and created in phase CF-2.
  incrementalCache: r2IncrementalCache,
});
