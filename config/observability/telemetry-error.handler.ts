import { ErrorHandler, Injectable } from '@angular/core';

// PII scrubber for telemetry and error logs (LGPD/GDPR).
// Makes sure e-mails, CPFs, JWTs, Bearer tokens and sensitive query params never leave the client.
const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const CPF_RE = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;
const JWT_RE = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
// After "#" come the OAuth implicit flow tokens; after ";", the Router matrix parameters. "senha" is Portuguese for password.
const SENSITIVE_PARAM_RE =
  /([?&#;](?:(?:access|refresh|id|auth|csrf|xsrf)_?token|token|jwt|auth|authorization|code|(?:client_?)?secret|(?:api_?)?key|password|passwd|pwd|senha|session(?:_?id)?|sid|otp|pin|cpf|cnpj|email)=)[^&\s#;]+/gi;

export function scrubPii(input: string): string {
  return input
    .replace(JWT_RE, '[REDACTED_JWT]')
    .replace(BEARER_RE, 'Bearer [REDACTED_TOKEN]')
    .replace(EMAIL_RE, '[REDACTED_EMAIL]')
    .replace(CPF_RE, '[REDACTED_CPF]')
    .replace(SENSITIVE_PARAM_RE, '$1[REDACTED]');
}

export function normalizeRoute(pathname: string): string {
  return pathname
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:uuid')
    .replace(/\/\d+(?=\/|$)/g, '/:id');
}

@Injectable()
export class TelemetryErrorHandler implements ErrorHandler {
  handleError(error: unknown): void {
    const rawMessage = error instanceof Error ? error.message : String(error);
    const payload = {
      message: scrubPii(rawMessage),
      route: typeof location !== 'undefined' ? normalizeRoute(location.pathname) : 'unknown',
      timestamp: new Date().toISOString(),
    };

    // Replace with the project's OpenTelemetry exporter / redacted endpoint
    console.error('[TelemetryError]', payload);
  }
}
