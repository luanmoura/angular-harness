---
name: deliver-feature
description: Entrega uma feature Angular de ponta a ponta seguindo spec aprovada, plano aprovado, implementação com testes, npm run verify e revisão isolada por subagente. Use apenas por invocação manual /deliver-feature com o id da spec.
argument-hint: "[id-da-spec, ex.: 001-export-csv]"
disable-model-invocation: true
allowed-tools: Read Grep Glob Edit Write Bash(npm run verify) Bash(npm run verify:fast) Bash(git status *) Bash(git diff *)
---

# Entregar a feature: $ARGUMENTS

Estado atual do repositório:
- Branch e mudanças: !`git status --short --branch || true`
- Specs existentes: !`ls docs/specs`

> Se a tarefa for um bug claro (< ~20 linhas) ou ajuste visual trivial, este fluxo é excessivo: informe o usuário e proponha teste de regressão vermelho → fix → `npm run verify`.

## Portas de saída (não avance para a etapa seguinte sem cumprir a anterior)

1. **Spec aprovada:** leia `docs/specs/$ARGUMENTS*.md` e `docs/adr/README.md` (não leia toda a pasta `docs/`). Se não existir spec com `Status: aprovada`, PARE e use a skill `spec-and-adr`. Liste no máximo 5 ambiguidades e aguarde aprovação.
2. **Plano (<= 15 linhas):** apresente os arquivos a criar/alterar, abordagem de estado (URL / `data-access/` / UI / `computed()`), riscos e testes previstos. Aguarde aprovação explícita antes de editar qualquer arquivo.
3. **Implementação + testes:** implemente estritamente conforme a spec e os ADRs. Crie ao menos um teste por critério de aceite (usando queries por role/label, cobrindo estados vazio/erro e teclado quando houver UI). Não enfraqueça testes existentes, não use `it.skip`/`.only`, não adicione dependências npm e não toque em arquivos fora do plano.
4. **Verify determinístico:** rode `npm run verify`. Se falhar, corrija a causa raiz e rode novamente até exit code `0`. Guarde o comando e as últimas 15 linhas da saída como evidência. Não chame revisores LLM com verify vermelho.
5. **Revisão isolada (máximo 2 rodadas):**
   - Acione o subagente `pr-reviewer` com: *"Revise as mudanças desta branch em relação a `main`, incluindo as não commitadas e os arquivos novos, contra `docs/specs/$ARGUMENTS*.md`. Arquivos alterados: <lista de `git status --short --untracked-files=all`>."*
   - Se ele responder `NADA REVISADO`, a revisão não aconteceu: corrija o motivo e acione de novo. Não conta como rodada nem como aprovação.
   - Se a feature alterou templates ou estilos, acione também o subagente `a11y-auditor` listando apenas os arquivos de UI alterados.
   - Corrija todos os itens `CRÍTICO` e `IMPORTANTE` válidos e rode `npm run verify` novamente. Após 2 rodadas com achados abertos, pare e escale para o humano.
6. **Entrega ao humano:** resuma em até 8 linhas: o que mudou, decisões tomadas, evidência do `npm run verify`, achados dispensados com justificativa e como validou teclado/UI. Se surgiu decisão arquitetural durável, rascunhe um ADR. **Não faça commit, push nem abra PR sem pedido explícito.**
