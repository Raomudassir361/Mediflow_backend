export const logger = {
  info(message, details = {}) {
    process.stdout.write(`${JSON.stringify({ level: "info", message, ...details })}\n`);
  },
  warn(message, details = {}) {
    process.stderr.write(`${JSON.stringify({ level: "warn", message, ...details })}\n`);
  },
  error(message, details = {}) {
    process.stderr.write(`${JSON.stringify({ level: "error", message, ...details })}\n`);
  }
};
