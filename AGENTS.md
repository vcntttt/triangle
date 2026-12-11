# AGENTS.md

Triangle es un issue tracker personal (TanStack Start + Convex self-hosted, single-user en `lib/current-user.ts`). Los scripts viven en `package.json`; el vocabulario de dominio en `CONTEXT.md`.

## Producto y arquitectura

- **Single-user personal:** no agregues abstracciones de organización, workspace o equipo salvo pedido explícito; no agregues branding ni enlaces de la plantilla original.
- **Doble superficie de issues:** todo cambio de datos, comportamiento o UI en `/issues` debe funcionar también en `/projects/$projectSlug?tab=issues` (comparte componentes y capas de datos y verifica ambas rutas).
- **Superficies secundarias:** `inbox` y gran parte de `settings` son placeholders de baja prioridad; no las pulas salvo que la tarea lo pida. `src/routes/$orgId*` son solo rutas heredadas de desvío.
- **Estado y datos:** el estado en `store/*` es solo de UI (no agregues caché de datos remotos de Convex en Zustand). `lib/db/*` es superficie de tipos de compatibilidad.
- **Convex real:** el CLI apunta al deployment self-hosted configurado vía `CONVEX_SELF_HOSTED_URL` / `CONVEX_SELF_HOSTED_ADMIN_KEY`; no crees deployments locales/anónimos para desarrollo normal.
- **Visual:** conserva el lenguaje visual actual (referencia: `/home/vrivera/git-packages/circle`).
- **Issue tracker:** lee `docs/agents/issue-tracker.md` antes de publicar planes o cambiar estados mediante el MCP `triangle`.

## Verificación

- `bun run check` (Oxfmt, Oxlint y typecheck), `node scripts/check-conventions.mjs` (pruebas: `node --test scripts/check-conventions.test.mjs`), `bun run test` (usa `node:test` bajo Bun porque la cola del observador requiere `bun:sqlite`, no `vp test`) y `bun run build`.
- `src/routeTree.gen.ts` se regenera en build/dev y queda fuera de lint/formato.
