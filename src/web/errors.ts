import http from "http";
import type { ErrorRequestHandler } from "express";

// Express's default handler prints the full stack for every error, including the 4xx ones
// body-parser raises for oversized, malformed or badly encoded bodies. Anyone can send those
// to /login, and the default json-file log driver does not rotate, so they could fill the
// disk. Without NODE_ENV=production the default handler also sends the stack, with server
// paths, back to the client.
//
// Client errors are logged as one line, at most once per error type per minute, with a count
// of what was suppressed. Server errors still get the full stack. Clients get only the status
// text.

const CLIENT_LOG_INTERVAL_MS = 60_000;
const lastLogged = new Map<string, { at: number; suppressed: number }>();

function statusOf(err: unknown): number {
  const e = err as { status?: unknown; statusCode?: unknown } | null;
  const raw = typeof e?.status === "number" ? e.status : typeof e?.statusCode === "number" ? e.statusCode : 500;
  return raw >= 400 && raw < 600 ? raw : 500;
}

function logClientError(status: number, err: unknown, now = Date.now()): void {
  const e = err as { type?: unknown; message?: unknown } | null;
  const type = typeof e?.type === "string" ? e.type : String(status);
  const entry = lastLogged.get(type);
  if (entry && now - entry.at < CLIENT_LOG_INTERVAL_MS) {
    entry.suppressed++;
    return;
  }
  const suppressed = entry?.suppressed ?? 0;
  lastLogged.set(type, { at: now, suppressed: 0 });
  const message = typeof e?.message === "string" ? e.message : "";
  const more = suppressed ? ` (+${suppressed} more since the last report)` : "";
  console.warn(`[web] ${status} ${type}: ${message}${more}`);
}

export const handleError: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const status = statusOf(err);
  if (status >= 500) {
    console.error(`[web] ${req.method} ${req.path} failed:`, err);
  } else {
    logClientError(status, err);
  }
  res.status(status).type("text/plain").send(http.STATUS_CODES[status] ?? "Error");
};
