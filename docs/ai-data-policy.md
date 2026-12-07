# Política de Dados e Privacidade para Agentes de Código

Dono: `<definir>` · Revisão: a cada 6 meses · Última revisão: `2026-12-06`

> Regra de ouro: **se entrou na janela de contexto, saiu da máquina.**

## 1. Contas e canais permitidos
- Somente login corporativo da organização (forçado em managed settings via `forceLoginMethod` e `forceLoginOrgUUID`).
- Contas pessoais (Free/Pro/Max) **não** são permitidas em código proprietário (termos consumer).
- Projetos sob requisito regulatório/ZDR usam exclusivamente a organização com ZDR habilitado (lembrando que ZDR **não** cobre servidores MCP nem integrações de terceiros).

## 2. Classificação de dados
| Classe | Exemplos | Pode entrar no contexto? |
|---|---|---|
| Público | Open source, docs públicas | Sim |
| Interno | Código-fonte proprietário | Sim (conta comercial) |
| Confidencial | Regras comerciais sensíveis | Somente com aprovação; **credenciais/segredos: nunca** |
| Pessoal / Regulado (LGPD) | CPF, e-mail de cliente, JWT, dados de saúde/cartão, dumps reais | **Não** — use apenas dados sintéticos ou redigidos |

## 3. Controles obrigatórios
- `permissions.deny` (ferramenta Read) e `guard-pretool.mjs` (shell) negam `.env*` (exceto `.env.example`), chaves e keystores, `secrets/` e as credenciais do usuário: SSH, nuvens, Kubernetes, GitHub CLI, Docker, npm, Git e Claude Code. A lista está em `.claude/settings.json`; credencial de outra ferramenta precisa ser incluída ali.
- `sandbox.enabled: true` com `denyRead: ["~/"]` e `network.allowedDomains` mínimo. Vale só para comandos de shell: Read, WebFetch e MCP têm outros controles (`docs/threat-model.md`).
- Retenção local reduzida: `cleanupPeriodDays: 14` em `.claude/settings.json`; disco criptografado; `~/.claude/projects/` tratado como dado sensível.
- Segredos no histórico reprovam o CI (job `secrets`, com gitleaks). Falso positivo entra em `.gitleaksignore`, com revisão do dono.
- Fixtures, mocks e briefings: **apenas dados sintéticos**.

## 4. Resposta a vazamento (se um segredo ou PII entrou no contexto)
1. **Rotacione e revogue** o segredo imediatamente (apagar o commit não invalida o que já foi enviado).
2. Apague o transcript local afetado em `~/.claude/projects/` e notifique Segurança / DPO.
3. Confirme conta utilizada, política de retenção/treino e se houve envio por `/feedback`.
4. Converta a falha em controle técnico (`deny`, hook, sandbox ou scanner) e adicione o teste que o prova em `tests/hooks/`.
