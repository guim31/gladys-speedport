// -----------------------------------------------------------------------------
// The errors of the Speedport client, sorted into a few kinds the rest of the
// code (and the user) can act on. A message never carries the password, the
// login proof nor the challenge (the session key): the client builds it from
// an HTTP status, a field of the box or a socket code.
// -----------------------------------------------------------------------------

export const ERROR_KINDS = Object.freeze({
  // Nothing answers at this address (refused, timeout, no route).
  UNREACHABLE: 'unreachable',
  // Something answers, but not the web interface of a Speedport.
  NOT_SPEEDPORT: 'not_speedport',
  // The box refused the password.
  AUTH: 'auth',
  // Too many failed logins: the box refuses any login for a while (login_locked).
  LOCKED: 'locked',
  // The box allows one web session, and someone else holds it (login_other):
  // the web interface is open in a browser.
  BUSY: 'busy',
  // The box refused a command, or answered something unexpected.
  PROTOCOL: 'protocol',
});

export class SpeedportError extends Error {
  /**
   * @param {string} kind one of ERROR_KINDS
   * @param {string} message safe to log
   * @param {object} [extra] { code, retryAfterSeconds, afterPassword }
   */
  constructor(
    kind,
    message,
    { code = null, retryAfterSeconds = null, afterPassword = false } = {},
  ) {
    super(message);
    this.name = 'SpeedportError';
    this.kind = kind;
    // The socket code (ECONNRESET…), when the network failed.
    this.code = code;
    // The lock delay announced by the box (login_locked), in seconds.
    this.retryAfterSeconds = retryAfterSeconds;
    // The password was sent before the failure: do not send it again at once.
    this.afterPassword = afterPassword;
  }
}

// Node error codes of a peer that does not answer (or no longer does).
const UNREACHABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EHOSTDOWN',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ECONNABORTED',
]);

/**
 * Turn a socket error into a SpeedportError.
 * @param {Error & { code?: string }} err
 * @param {string} where e.g. "GET /data/Status.json"
 */
export function networkError(err, where) {
  if (err instanceof SpeedportError) {
    return err;
  }
  const code = err?.code ?? '';
  if (UNREACHABLE_CODES.has(code)) {
    return new SpeedportError(ERROR_KINDS.UNREACHABLE, `${where}: no answer (${code})`, { code });
  }
  if (/^HPE_/.test(code) || /^ERR_SSL|^EPROTO$/.test(code)) {
    return new SpeedportError(ERROR_KINDS.NOT_SPEEDPORT, `${where}: not an HTTP answer (${code})`, {
      code,
    });
  }
  return new SpeedportError(
    ERROR_KINDS.UNREACHABLE,
    `${where}: ${code || err?.message || 'connection failed'}`,
    { code: code || null },
  );
}
