---
paths:
  - "**/src/app/**/auth/**"
  - "**/src/app/core/**"
  - "**/src/index.html"
  - "**/src/app/app.config.ts"
  - "proxy.conf*.json"
---

# Segurança Web (OWASP / ASVS), Identidade (NIST SP 800-63), CSP/CORS e Privacidade (LGPD/GDPR)

## Identidade e sessão (NIST SP 800-63 — cliente Angular)
- Formulários de senha não impõem regras arbitrárias de composição (símbolos/maiúsculas obrigatórios) nem truncamento silencioso; aceite senhas longas (>= 64 caracteres), permita colar (`paste`) e suporte gerenciadores de senha (`autocomplete="current-password"` / `"new-password"` / `"one-time-code"`).
- Mensagens de login/recuperação de senha devem ser genéricas: nunca revele se um e-mail/usuário existe.
- Nunca armazene tokens de sessão, JWT ou refresh tokens em `localStorage` ou `sessionStorage`; prefira cookies `HttpOnly; Secure; SameSite` gerenciados pelo backend (BFF) ou memória de curta duração quando inevitável.
- Prepare fluxos de sessão para expiração limpa (limpar estado reativo em memória ao deslogar ou receber `401`) e suporte a MFA/WebAuthn sem quebrar teclado/acessibilidade.

## OWASP Web Top 10 / ASVS (cliente)
- Autorização real é sempre imposta no backend; guards de rota (`CanActivateFn`/`CanMatchFn`) servem apenas para UX, nunca como controle de acesso único.
- Habilite proteção XSRF (`withXsrfConfiguration`) quando usar autenticação por cookie.
- Bloqueie Open Redirect: nunca passe query params ou input do usuário diretamente para `router.navigateByUrl(...)` ou `window.location.href` sem validar que o caminho é relativo e pertence a uma allowlist interna.
- Nunca use `eval()`, `new Function()`, `document.write()` nem `bypassSecurityTrust*` sem revisão explícita de segurança e origem controlada.

## CSP e CORS
- Mantenha o app compatível com CSP estrito: sem scripts/estilos inline (`unsafe-inline`) e sem `unsafe-eval`. Ao usar estilos gerados pelo Angular sob CSP estrito, configure `CSP_NONCE` (ou atributo `ngCspNonce`).
- Em `proxy.conf*.json` ou configurações locais, nunca combine `Access-Control-Allow-Origin: *` com `Access-Control-Allow-Credentials: true` nem desabilite verificação TLS em produção.

## Privacidade (LGPD / GDPR)
- Minimize dados coletados e exibidos; nunca envie PII (CPF, e-mail, JWT, query strings sensíveis) para `console.log`, analytics ou telemetria de erro — passe sempre pelo scrubber de PII (`TelemetryErrorHandler`).
- Scripts de analytics/marketing só podem ser inicializados após consentimento explícito do usuário.
