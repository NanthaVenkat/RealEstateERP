/**
 * Starts the built-in automation scheduler when the Node.js server boots (not in the edge runtime).
 * The `if` block form lets Next.js drop the Node-only import from the edge bundle.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.AUTOMATION_SCHEDULER !== "off") {
      const { startScheduler } = await import("./lib/scheduler");
      startScheduler();
    }
  }
}
