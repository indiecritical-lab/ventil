/** Runs once when the server starts: schedules the daily database backup (Node.js runtime only). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startBackups } = await import("./lib/server/backup");
  startBackups();
}
