const REDACTED = '[REDACTED]';

/** Files whose purpose is to hold secrets. They are never read. */
const SECRET_PATH =
  /(^|\/)(\.env(\.(?!example$|sample$|template$)[^/]*)?|\.npmrc|\.pypirc|\.netrc|id_rsa|id_ed25519|id_ecdsa|credentials(\.json)?|service-account[^/]*\.json)$|\.(pem|key|p12|pfx|jks|keystore|kdbx)$/i;

export const isSecretPath = (path: string): boolean => SECRET_PATH.test(path);

const TOKENS = [
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, // AWS
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g, // GitHub
  /\bgithub_pat_[A-Za-z0-9_]{40,}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}/g, // Google
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, // Slack
  /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}/g, // Stripe
  /\bsk-[A-Za-z0-9_-]{20,}/g, // OpenAI, Anthropic
  /\bnpm_[A-Za-z0-9]{36}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, // JWT
  /(?<=:\/\/[^\s:/@'"]{1,100}:)[^\s@'"${}<>]{3,}(?=@)/g, // password in a URL
];
/** `password = "literal"`, but not `password = env.PASSWORD`. */
const ASSIGNED =
  /((?:password|passwd|secret|api[_-]?key|access[_-]?token|private[_-]?key|client[_-]?secret)["']?\s*[:=]\s*)(["'])(?!\$\{)[^"'\s]{8,}\2/gi;
const PEM_BLOCK = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;

/**
 * Hides credentials before code is sent to Gemini or stored in a checkpoint.
 * The number of lines stays the same, so that line numbers remain correct.
 */
export function redactSecrets(text: string): string {
  let result = text.replace(PEM_BLOCK, (block) => block.split('\n').map(() => REDACTED).join('\n'));
  for (const pattern of TOKENS) result = result.replace(pattern, REDACTED);
  return result.replace(ASSIGNED, (_match, before: string, quote: string) => `${before}${quote}${REDACTED}${quote}`);
}
