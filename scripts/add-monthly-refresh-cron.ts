/**
 * Register monthly data refresh cron job.
 * Runs 2nd/8th/16th of each month 09:00 WIB (02:00 UTC).
 *   2nd  → CPI (released ~1st), PMI (released ~1st)
 *   8th  → cadev (released ~7th), HBA, SRBI outstanding
 *   16th → trade balance (released ~15th), APBN revenue
 * Idempotent — removes existing job with same name before re-adding.
 */

import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { loadCronStore, saveCronStore } from '../src/cron/store.js';
import type { CronJob } from '../src/cron/types.js';

const JOB_NAME = 'Indonesia Monthly Data Refresh';

const store = loadCronStore();
store.jobs = store.jobs.filter((j) => j.name !== JOB_NAME);

const now = Date.now();

const job: CronJob = {
  id: randomBytes(8).toString('hex'),
  name: JOB_NAME,
  description: 'Monthly auto-refresh: CPI/PMI (2nd), cadev/HBA/SRBI (8th), trade_balance (16th) → DB. 09:00 WIB.',
  enabled: true,
  createdAtMs: now,
  updatedAtMs: now,
  schedule: {
    kind: 'cron',
    expr: '0 2 2,8,16 * *',  // 02:00 UTC = 09:00 WIB, 2nd/8th/16th of each month
    tz: 'UTC',
  },
  payload: {
    message: [
      '[MONTHLY DATA REFRESH — AUTO]',
      'Run the monthly macro data refresh script.',
      'Execute: bun scripts/refresh-monthly-data.ts',
      'This fetches: CPI/PMI (BPS/S&P), cadev (BI), HBA (ESDM), SRBI outstanding (BI),',
      'trade balance (BPS), ULN/GDP (SULNI), GDP (BPS), unemployment, subsidi, CPO.',
      'After completion, confirm which indicators were updated and their values.',
      'If any fetch failed, report which ones and why.',
    ].join('\n'),
  },
};

store.jobs.push(job);
saveCronStore(store);

console.log(`✓ Registered cron: "${JOB_NAME}"`);
console.log(`  Schedule: 2nd/8th/16th of month 09:00 WIB (02:00 UTC)`);
console.log(`  Job ID: ${job.id}`);
console.log(`  Total active jobs: ${store.jobs.filter(j => j.enabled).length}`);
