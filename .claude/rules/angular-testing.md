---
paths:
  - "{src,libs,projects,apps,e2e}/**/*.spec.ts"
---

# Testes Angular, Acessibilidade e Anti-Reward-Hacking

## Fluxo e execução
- Em correção de bug: escreva primeiro o teste que reproduz o defeito, rode `npm run test:ci` e confirme que falha pelo motivo esperado (não por erro de setup) antes de editar código de produção.
- Execute sempre em modo não-interativo (`npm run test:ci` ou `ng test --no-watch --no-progress`), nunca em watch mode.

## Testes de componente (Vitest + Testing Library)
- Priorize queries como o usuário interage: `getByRole` (com `{ name }`) → `getByLabelText` → `getByText` → `getByTestId` (último recurso). Evite seletores por classe CSS utilitária ou asserções sobre estado privado interno.
- Atualize inputs com `fixture.componentRef.setInput(...)` e aguarde estabilidade com `await fixture.whenStable()` (evite depender de `fixture.detectChanges()` que mascara falhas de zoneless).
- Teste a página pela rota (`RouterTestingHarness` com `HttpTestingController`), não instanciando a classe: é assim que o estado na URL é exercitado.
- Em `<select>`, passe a opção por role (`selectOptions(combobox, getByRole('option', { name }))`): o texto renderizado pelo Angular tem espaços que a busca por string não ignora.
- Controle tempo e datas com `vi.useFakeTimers()` + `vi.setSystemTime(...)` / `await vi.runAllTimersAsync()`, em vez de `fakeAsync`.
- Todo componente novo cobre: caminho feliz, estado vazio, estado de erro e interação por teclado (Tab/Enter/Espaço/Esc via `userEvent`).

## Acessibilidade (axe) e regressão visual (Playwright)
- Em testes `axe-core`, analise cada estado interativo relevante (vazio, erro, modal/menu aberto), não apenas o carregamento inicial.
- `disableRules` e `exclude` no `AxeBuilder` só são permitidos com comentário `// a11y-waiver: #<issue>`.
- Nunca execute `--update-snapshots` (`-u`) nem amplie `maxDiffPixels`/`threshold` para fazer um teste visual passar; relate o diff para decisão humana.

## Anti-reward-hacking
- Nunca remova nem enfraqueça asserções existentes (`toBe(42)` trocado por `toBeTruthy()` ou `toBeGreaterThan(0)`, `expect` posto dentro de `if` ou de `try/catch`, caso retirado de `it.each`). O CI compara cada spec com a base e reprova; se a regra de negócio mudou mesmo, explique e deixe a label `assertions-approved` para o humano.
- Componente, diretiva, pipe, adapter e função de `core/domain` novos têm spec ao lado (`x.ts` e `x.spec.ts`): sem ele, o CI reprova.
- Não mude o valor esperado para acompanhar o código sem um requisito que o justifique.
- Nunca deixe `it.skip`, `{ skip: true }`, `ctx.skip()`, `xit`, `fit`, `fdescribe`, `.only` ou mocks que apenas devolvem o valor esperado sem exercitar a lógica.
- Todo teste novo precisa falhar se o comportamento testado for quebrado propositalmente.
