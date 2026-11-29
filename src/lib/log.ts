/** Structured JSON logs. Never log secrets or document bodies. */
type Fields = Record<string, unknown>;
const emit = (level: string, msg: string, f: Fields = {}) =>
  console[level === "error" ? "error" : "log"](JSON.stringify({ t: new Date().toISOString(), level, msg, ...f }));
export const log = {
  info: (m: string, f?: Fields) => emit("info", m, f),
  warn: (m: string, f?: Fields) => emit("warn", m, f),
  error: (m: string, f?: Fields) => emit("error", m, f),
};
