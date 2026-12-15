import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { dailyImports, saveReports } from '@/db/services/marketing-external';
import { getMarketingLocalReconciliation } from '@/db/services/marketing-reconciliation';
import { isGa4ReportingDay, reportingConfig, sources } from '@/lib/analytics/marketing-reporting';
import { exportReport } from '@/lib/analytics/marketing-export';

const date = (ms: number) => new Date(ms).toISOString().slice(0, 10);
async function main() {
  const [mode, input] = process.argv.slice(2);
  if (mode === 'import') {
    const rows = dailyImports.parse(JSON.parse(await readFile(input, 'utf8')));
    await saveReports(rows, 'import');
    console.info({ imported: rows.length });
    return;
  }
  if (mode !== 'refresh') throw Error('Expected refresh or import');
  const config = reportingConfig.parse(JSON.parse(process.env.MARKETING_REPORTING_CONFIG ?? '{}'));
  const asOf = new Date();
  const days = input
    ? [z.iso.date().parse(input)]
    : [0, 1, 2, 3, 4].map((n) => date(+asOf - n * 86400000));
  for (const day of days) {
    const tasks = sources(day, config, asOf);
    const local = await getMarketingLocalReconciliation({
      startDate: day,
      endDateExclusive: date(Date.parse(day) + 86400000),
      asOf,
      ga4ActiveFrom: config.ga4ActiveFrom ? new Date(config.ga4ActiveFrom) : undefined,
      adsActiveFrom: config.adsActiveFrom ? new Date(config.adsActiveFrom) : undefined,
    }).catch(() => null);
    if (local) {
      const sum = (key: 'missing' | 'failed' | 'duplicate' | 'overdue' | 'missingSession') =>
        local.coverage.reduce((n, r) => n + r[key], 0);
      tasks.health = async () => ({
        day,
        timezone: 'UTC',
        source: 'health',
        figures: {
          missing: sum('missing'),
          failed: sum('failed'),
          duplicates: sum('duplicate'),
          overdue: sum('overdue'),
          missingSession: sum('missingSession'),
          suppressionAlerts: local.coverage.filter(
            (r) => r.actual >= 10 && r.suppressed / r.actual >= 0.5,
          ).length,
        },
      });
      if (config.exportDataset && day < date(+asOf) && isGa4ReportingDay(day, config))
        tasks.export = () => exportReport(day, local.purchases, config);
    } else {
      console.warn({ day, source: 'health', status: 'unavailable' });
      process.exitCode = 1;
    }
    for (const [name, read] of Object.entries(tasks)) {
      try {
        const row = await read();
        if (!row) {
          console.info({ day, source: name, status: 'pending' });
          continue;
        }
        await saveReports([row], 'api');
        console.info({ day, source: name, figures: row.figures });
      } catch {
        const late = name === 'export' && +asOf - Date.parse(day) < 3 * 86400000;
        console.warn({ day, source: name, status: late ? 'pending' : 'unavailable' });
        if (!late) process.exitCode = 1;
      }
    }
  }
}
main().catch(() => {
  console.error('Marketing refresh failed. Check configuration, imports and database access.');
  process.exitCode = 1;
});
