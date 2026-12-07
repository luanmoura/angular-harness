@AGENTS.md

## Claude Code
- Mudanças em áreas críticas (ex.: `src/app/billing/`, autenticação, pagamentos) começam em Plan Mode (`/plan`).
- Preferências pessoais ficam em `CLAUDE.local.md` (gitignored). Este arquivo importa `@AGENTS.md` justamente para evitar que um `CLAUDE.local.md` oculte o `AGENTS.md`.
- Troque de tarefa com `/clear <nome>` (use `/resume` para voltar). Após 2 correções falhas no mesmo erro, faça `/rewind` ou `/clear` com um briefing melhor.

## Onde está o resto (carrega sob demanda — leia só quando aplicável)
- Componentes, Signals, zoneless e RxJS: `.claude/rules/angular-components.md` (ao tocar qualquer `.ts` de `src/app/` ou `libs/`)
- UI, WCAG 2.2 AA e Design System: `.claude/rules/angular-ui.md` (ao tocar `.html`, `.css`, `.scss`, `libs/ui/`)
- Testes e anti-reward-hacking: `.claude/rules/angular-testing.md` (ao tocar `*.spec.ts`)
- Segurança Web, NIST, CSP/CORS e LGPD: `.claude/rules/angular-security.md` (ao tocar `auth/`, `core/`, `index.html`)
- Código legado (Strangler Fig): `.claude/rules/legacy-brownfield.md` (ao tocar `src/app/legacy/**`)
- Fronteira de dados não confiáveis: `.claude/rules/untrusted-data.md`
- Skills: `/angular-feature`, `/spec-and-adr`, `/deliver-feature` (manual), `/migrate-legacy-slice` (manual), `/harness-init` (manual), `/release` (manual)
- Subagentes somente-leitura: `pr-reviewer`, `a11y-auditor`, `codebase-scout`
- ADRs: `docs/adr/README.md` · Specs: `docs/specs/` · Runbook: `docs/runbooks/agent-recovery.md`
- Adoção, sandbox e branch protection: `docs/adoption.md` · Riscos e controles: `docs/threat-model.md`

## Compact Instructions
Ao compactar (`/compact`), preserve:
- Lista de arquivos alterados e o motivo de cada mudança.
- Decisões aprovadas ou rejeitadas pelo usuário e ADRs/specs consultados.
- Comando de verificação (`npm run verify`) e o último resultado observado.
- Erros abertos, riscos e próximos passos pendentes.

Descarte: saídas completas de comandos antigos, logs já analisados e buscas exploratórias concluídas.

<!-- Notas de manutenção (removidas do contexto pelo Claude Code):
- Revise este arquivo a cada release com /context all e /doctor prompt-audit.
- Mantenha AGENTS.md + CLAUDE.md abaixo de ~150 linhas no total.
- Qualquer regra com zero exceções pertence a .claude/hooks/, permissions.deny ou CI, não a texto. -->
