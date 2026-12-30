const REDACTED = '[Redacted]';

/** What request logs leave out: credentials, and search text, which can hold personal data. */
export const requestRedaction = {
  paths: ['req.headers.authorization', 'req.query.search', 'req.url'],
  censor: (value: unknown, path: string[]): unknown =>
    path.at(-1) === 'url' && typeof value === 'string'
      ? value.replace(/([?&]search=)[^&]*/gi, `$1${REDACTED}`)
      : REDACTED,
};
