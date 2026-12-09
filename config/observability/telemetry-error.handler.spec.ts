import { describe, it, expect } from 'vitest';
import { normalizeRoute, scrubPii } from './telemetry-error.handler';

describe('TelemetryErrorHandler PII scrubber', () => {
  it('removes e-mail, CPF, JWT, Bearer and sensitive query strings', () => {
    const raw =
      'Failure for ana@example.com CPF 123.456.789-00 Bearer abc.def.ghi ' +
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig /callback?token=secret123&page=2';

    const clean = scrubPii(raw);

    expect(clean).not.toContain('ana@example.com');
    expect(clean).not.toContain('123.456.789-00');
    expect(clean).not.toContain('abc.def.ghi');
    expect(clean).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(clean).not.toContain('secret123');
    expect(clean).toContain('page=2');
  });

  it.each([
    '/callback?code=SECRET&state=1',
    '/callback#access_token=SECRET&token_type=x',
    '/callback#id_token=SECRET',
    '/x?a=1&refresh_token=SECRET',
    '/x?client_secret=SECRET',
    '/x?senha=SECRET',
    '/x?session_id=SECRET',
    '/x?api_key=SECRET#top',
    '/x?apiKey=SECRET',
    '/reset;token=SECRET',
  ])('removes the credential from the URL: %s', (url) => {
    expect(scrubPii(url)).toBe(url.replace('SECRET', '[REDACTED]'));
  });

  it.each(['/x?page=2&sort=code', '/x?zipcode=01310', '/x?keyword=note', '/x?author=ana'])(
    'keeps the common parameter: %s',
    (url) => {
      expect(scrubPii(url)).toBe(url);
    },
  );

  it('normalizes numeric IDs and route UUIDs to avoid high cardinality and leaks', () => {
    expect(normalizeRoute('/orders/98421/items/550e8400-e29b-41d4-a716-446655440000')).toBe(
      '/orders/:id/items/:uuid',
    );
  });
});
