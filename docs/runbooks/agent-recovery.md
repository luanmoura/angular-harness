# Runbook — Recuperação de Execução Autônoma do Agente

> Checkpoints (`/rewind`) cobrem **apenas** edições feitas pelas ferramentas de arquivo do Claude Code; não rastreiam alterações feitas só por Bash, edições de subagentes nem symlinks. **Git continua obrigatório.**

## Antes de delegar (prevenção)
```bash
npm run agent:preflight   # valida árvore limpa, bloqueia main e cria tag pre-agent-<timestamp>
```
Para trabalho paralelo, use uma worktree por tarefa independente:
```bash
git worktree add ../wt-feature-x -b agent/feature-x
cd ../wt-feature-x && npm ci   # a worktree nasce sem node_modules
# ao finalizar:
git worktree remove ../wt-feature-x && git worktree prune
```
Os hooks acompanham a sessão: com o agente em uma worktree, o guard protege os arquivos dela e o Stop verifica o código dela. Sem `npm ci`, o Stop bloqueia o encerramento e pede a instalação.

## Quando algo der errado (em ordem)
> Os comandos destrutivos abaixo são para a pessoa. O guard os nega ao agente de propósito.

1. **Pare sem destruir evidência:** pressione `Ctrl+C` (`SIGINT`) na sessão local ou cancele o workflow no GitHub Actions.
2. **Congele e meça antes de restaurar:**
   ```bash
   git status --short --untracked-files=all
   git diff --stat
   git log --oneline pre-agent-<ts>..HEAD
   ```
3. **Escolha a ferramenta pela origem do dano:**
   - Editado pelas tools `Edit`/`Write` da sessão principal → `/rewind` (`Esc Esc`, *Restore code*).
   - Alterado ou apagado via `Bash`, ou por subagente → **Git**.
   - Já publicado em branch compartilhada → **nunca** `push --force`; use `git revert`.
4. **Restaurar código via Git:**
   ```bash
   # Restaurar apenas um diretório específico:
   git restore --source=pre-agent-<ts> -- src/app/features/billing

   # Ou voltar a branch inteira ao ponto de retorno:
   git reset --hard pre-agent-<ts>

   # Limpar arquivos novos untracked (SEMPRE dry-run -n antes; NUNCA -x no automático):
   git clean -n -d
   git clean -fd
   ```
5. **Recuperar commit perdido:**
   ```bash
   git reflog
   git branch rescue <sha>
   ```
6. **Se houve exposição de segredo:** rotacione a credencial imediatamente (ver `docs/ai-data-policy.md`).
7. **Feche o ciclo:** registre a causa em `docs/harness-log.md`, adicione o controle (`deny`, hook em `.claude/hooks/`, limite menor ou `CODEOWNERS`) e escreva o teste que prova o controle em `tests/hooks/` ou `tests/scripts/`.
