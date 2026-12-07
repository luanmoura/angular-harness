# 0002. Fronteiras de estado do frontend Angular

Status: aceito
Data: 2026-12-06

## Contexto
Sem fronteiras explícitas, telas geradas por humanos ou agentes misturam filtros em `BehaviorSubject`, duplicam listas derivadas sincronizadas por `effect()` e quebram F5, links compartilháveis e compatibilidade com modo zoneless.

## Decisão
Nós vamos atribuir cada categoria de estado a um único dono:

| Tipo de estado | Dono | Mecanismo Angular | Sobrevive a F5? |
|---|---|---|---|
| Filtros, ordenação, página, aba, id selecionado | **URL** | `input()` via `withComponentInputBinding()` + `router.navigate(..., { queryParamsHandling: 'merge' })` | Sim |
| Dados vindos do backend (server state) | **`data-access/`** | `resource()` / `httpResource()` + Adapter puro DTO → domínio | Refaz fetch |
| Interação efêmera (modal aberto, rascunho não submetido) | **Componente** | `signal()` local | Não |
| Derivado de qualquer estado acima | **Nenhum (calculado)** | `computed()` (ou `linkedSignal()` se editável) | n/a |

- Nós não vamos usar store global (ex.: NgRx global) nem `BehaviorSubject` em services para estado de tela de listagem/leitura: o boilerplate não se paga quando a URL e `resource()` resolvem o ciclo de vida.
- Reavaliar se surgir estado transacional complexo compartilhado simultaneamente por mais de 3 features independentes com edição colaborativa ou offline-first.

## Consequências
- **Positivas:** F5, botão voltar e links compartilhados funcionam por construção; zero sincronização manual via `effect()`; compatível com zoneless e `OnPush`.
- **Negativas:** perdemos time-travel debugging global centralizado e exigimos disciplina de `transform` nos `input()` de query params (pois params ausentes chegam como `undefined`).
- **Neutras / a monitorar:** `pr-reviewer` e lint bloqueiam novos `BehaviorSubject` e `subscribe()` em componentes para estado de tela.
