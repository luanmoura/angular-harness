---
name: release
description: Prepara um release do app Angular (verificação completa, bump de versão SemVer via Conventional Commits, atualização de CHANGELOG.md e preparo de tag). Só por invocação manual /release.
disable-model-invocation: true
allowed-tools: Read Grep Glob Edit Write Bash(npm run verify) Bash(git status *) Bash(git log *) Bash(git diff *)
---

# Preparar Release

Estado atual:
- Branch e working tree: !`git status --short --branch || true`
- Última tag: !`git describe --tags --abbrev=0 2>/dev/null || echo "SEM TAG ANTERIOR"`

## Procedimento
1. **Pré-condições:** confirme que está na branch principal (`main`) e que `git status --short` está completamente limpo. Se não estiver, PARE e informe o usuário.
2. **Gate completo:** rode `npm run verify` (incluindo `build:prod` com budgets). Só prossiga com exit code `0`.
3. **SemVer por Conventional Commits:** inspecione `git log <ultima-tag>..HEAD --oneline`:
   - `BREAKING CHANGE` ou `!:` → **MAJOR** (inclui remoção/renomeação de token ou alteração de contrato/contraste em Design System).
   - `feat:` → **MINOR**.
   - `fix:` → **PATCH**.
4. **Atualizar artefatos:** proponha a nova versão e o trecho do `CHANGELOG.md` (uma linha por PR, apenas mudanças visíveis). Após aprovação do usuário, atualize `package.json` e `CHANGELOG.md`.
5. **Tag e publicação:** **NÃO** crie tag nem dê `git push` automaticamente; apresente os comandos exatos (`git commit`, `git tag v<versão>`, `git push origin main --follow-tags`) e aguarde confirmação explícita do usuário. O CI publica; nunca publique da máquina local.
