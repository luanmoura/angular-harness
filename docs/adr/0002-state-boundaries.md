# 0002. State boundaries of the Angular frontend

Status: accepted
Date: 2026-12-06

## Context
Without explicit boundaries, screens written by people or agents mix filters into `BehaviorSubject`, duplicate derived lists kept in sync through `effect()`, and break F5, shareable links and compatibility with zoneless mode.

## Decision
We will assign each category of state to a single owner:

| State type | Owner | Angular mechanism | Survives F5? |
|---|---|---|---|
| Filters, sorting, page, tab, selected id | **URL** | `input()` through `withComponentInputBinding()` + `router.navigate(..., { queryParamsHandling: 'merge' })` | Yes |
| Data from the backend (server state) | **`data-access/`** | `resource()` / `httpResource()` + a pure DTO → domain Adapter | Fetches again |
| Ephemeral interaction (open modal, unsubmitted draft) | **Component** | Local `signal()` | No |
| Derived from any state above | **None (computed)** | `computed()` (or `linkedSignal()` if editable) | n/a |

- We will not use a global store (e.g. global NgRx) or `BehaviorSubject` in services for list/read screen state: the boilerplate does not pay off when the URL and `resource()` handle the lifecycle.
- Revisit if complex transactional state appears, shared at the same time by more than 3 independent features with collaborative editing or offline-first.

## Consequences
- **Positive:** F5, the back button and shared links work by construction; no manual sync through `effect()`; compatible with zoneless and `OnPush`.
- **Negative:** we lose centralized global time-travel debugging, and we require discipline with `transform` on query param `input()`s (absent params arrive as `undefined`).
- **Neutral / to watch:** `pr-reviewer` and lint block new `BehaviorSubject` and `subscribe()` in components for screen state.
