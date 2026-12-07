import { describe, it, expect } from 'vitest';
import { normalizeRoute, scrubPii } from './telemetry-error.handler';

describe('TelemetryErrorHandler PII scrubber', () => {
  it('remove e-mail, CPF, JWT, Bearer e query strings sensíveis', () => {
    const raw =
      'Falha para ana@empresa.com CPF 123.456.789-00 Bearer abc.def.ghi ' +
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig /callback?token=segredo123&page=2';

    const clean = scrubPii(raw);

    expect(clean).not.toContain('ana@empresa.com');
    expect(clean).not.toContain('123.456.789-00');
    expect(clean).not.toContain('abc.def.ghi');
    expect(clean).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(clean).not.toContain('segredo123');
    expect(clean).toContain('page=2');
  });

  it.each([
    '/callback?code=SEGREDO&state=1',
    '/callback#access_token=SEGREDO&token_type=x',
    '/callback#id_token=SEGREDO',
    '/x?a=1&refresh_token=SEGREDO',
    '/x?client_secret=SEGREDO',
    '/x?senha=SEGREDO',
    '/x?session_id=SEGREDO',
    '/x?api_key=SEGREDO#topo',
    '/x?apiKey=SEGREDO',
    '/reset;token=SEGREDO',
  ])('remove a credencial da URL: %s', (url) => {
    expect(scrubPii(url)).toBe(url.replace('SEGREDO', '[REDACTED]'));
  });

  it.each(['/x?page=2&sort=code', '/x?zipcode=01310', '/x?keyword=nota', '/x?author=ana'])(
    'preserva o parâmetro comum: %s',
    (url) => {
      expect(scrubPii(url)).toBe(url);
    },
  );

  it('normaliza IDs numéricos e UUIDs de rota para evitar alta cardinalidade e vazamento', () => {
    expect(normalizeRoute('/orders/98421/items/550e8400-e29b-41d4-a716-446655440000')).toBe(
      '/orders/:id/items/:uuid',
    );
  });
});
