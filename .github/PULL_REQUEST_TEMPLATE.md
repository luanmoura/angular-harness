## O que e por quê (1–3 linhas, imperativo)
<!-- Ex.: "Mover filtros de fatura para a URL, para o link compartilhado abrir já filtrado." -->
Spec / Issue / ADR: #

## Onde o revisor deve olhar
<!-- Estado, concorrência, segurança, acessibilidade, dependências novas. Riscos e o que ficou de fora. -->

## O que o CI não vê
- [ ] Um assunto só; refatoração estrutural está em PR separado de mudança funcional
- [ ] Quebrei o código de propósito e o teste novo falhou (como: ____)
- [ ] Li o diff dos `*.spec.ts` primeiro: nenhum valor esperado mudou sem requisito que justifique
- [ ] Achados do `pr-reviewer` resolvidos ou justificados acima
- [ ] UI alterada: naveguei só com teclado e anexei antes/depois (ou N/A)
- [ ] Mexi em gate ou baseline visual (`.claude/`, `.github/`, `scripts/`, configs, snapshots): motivo acima (ou N/A)
