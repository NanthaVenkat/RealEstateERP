import { runAutomations } from "./services/automation";

const g = globalThis as unknown as { __bbitScheduler?: NodeJS.Timeout };

/**
 * Built-in scheduler: runs the switched-on automation rules every AUTOMATION_INTERVAL_MINUTES (default 15) inside the
 * server process. Several server instances are safe: a database lease lets only one run at a time.
 * Set AUTOMATION_SCHEDULER=off to rely on an external cron calling /api/cron/automations instead.
 */
export function startScheduler() {
  if (g.__bbitScheduler) return;
  const minutes = Math.min(60, Math.max(1, Number(process.env.AUTOMATION_INTERVAL_MINUTES) || 15));
  const tick = () => runAutomations("SCHEDULED").catch((e) => console.error("Automation run failed", e));
  setTimeout(tick, 60_000).unref?.();
  g.__bbitScheduler = setInterval(tick, minutes * 60_000);
  g.__bbitScheduler.unref?.();
  console.log(`Automation scheduler started (every ${minutes} min).`);
}
