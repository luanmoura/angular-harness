# Briefing: <título curto>

## 1. Objetivo (resultado observável)
<Quando isto estiver pronto, o usuário ou desenvolvedor consegue ___.>

## 2. Contexto (o que o código não mostra)
- Por que agora / impacto / sintoma reproduzido:
- Decisões já tomadas: `@docs/adr/0002-state-boundaries.md` · `@docs/specs/NNN-slug.md`

## 3. Leia primeiro
- `@src/app/features/.../referencia.ts` (padrão da casa a seguir)
- `@src/app/features/.../alvo.ts`

## 4. Restrições
- Não mexer em: `<arquivos/áreas>`
- Sem dependências npm novas; sem refactor fora do escopo.
- Pare e pergunte se: `<condição que indica premissa incorreta>`

## 5. Verificação (critérios de aceite)
- [ ] `<teste vermelho antes do fix ou comando>` -> `<resultado esperado>`
- [ ] `npm run verify` com exit code `0`

## 6. Saída esperada
Resumo em até 8 linhas com: arquivos alterados, decisões, últimas linhas do `npm run verify` e eventuais dúvidas.
