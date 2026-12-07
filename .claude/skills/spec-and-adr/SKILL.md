---
name: spec-and-adr
description: Cria uma spec de 1 página com critérios de aceite executáveis e, quando houver decisão arquitetural durável, um ADR no formato Nygard. Use quando a feature for ambígua, tiver casos de borda ou alterar padrão de arquitetura, estado, contrato ou biblioteca. Não use para bug claro, ajuste visual ou refactor mecânico.
when_to_use: Pedidos como "especifique", "escreva a spec", "planeje a feature", "documente a decisão", "crie um ADR" ou features com regras de negócio, limites de volume, segurança ou contratos de API.
argument-hint: "[descrição da feature ou decisão]"
---

# Spec e ADR para: $ARGUMENTS

## 1. Triagem (responda antes de criar arquivos)
- Bug reproduzível com causa conhecida (< ~20 linhas), ajuste visual/copy ou refactor mecânico?
  → **Não crie spec.** Diga isso, proponha o teste de regressão vermelho → fix → `npm run verify` e pare.
- Feature pequena e óbvia (ex.: novo campo simples em formulário)?
  → Escreva uma mini-spec de 5 linhas direto no chat; não crie arquivo.
- Feature ambígua, com regras de negócio, casos de borda ou risco? → **Spec de 1 página.**
- Decisão difícil de reverter (estado, biblioteca, transporte, estrutura de pastas, contrato)? → **ADR** (além da spec, se houver feature).

## 2. Contexto mínimo
Leia `docs/adr/README.md` e apenas os arquivos diretamente relacionados. Não leia toda a pasta `docs/`.

## 3. Entrevista rápida
Faça até **5 perguntas de múltipla escolha** apenas sobre o que o código não responde:
- Dono de cada estado (URL, server state, UI state) e comportamento no F5/link.
- Limites de volume, performance, paginação ou concorrência.
- Segurança, permissões, PII e formatos/encoding (ex.: datas UTC ISO-8601).
- Acessibilidade/teclado e o que fica explicitamente **fora de escopo**.

Aguarde as respostas antes de escrever os documentos.

## 4. Escrever os artefatos
- **Spec (`docs/specs/NNN-slug.md`, próximo número livre, <= 1 página):** use `docs/specs/TEMPLATE.md`. Cada critério de aceite precisa de um comando ou teste verificável associado.
- **ADR (`docs/adr/NNNN-slug.md`, formato Nygard, 1–2 páginas):** use `docs/adr/0001-template.md`. Inclua alternativas descartadas, **consequências negativas obrigatórias** e gatilho de reabertura. Atualize `docs/adr/README.md` (1 linha por ADR). Nunca reescreva um ADR aceito.

## 5. Parar
Liste quaisquer ambiguidades restantes e peça aprovação explícita (`Status: aprovada` / `aceito`). **Não implemente código nesta etapa.**
