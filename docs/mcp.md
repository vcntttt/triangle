# Triangle MCP

Triangle includes a remote MCP server at `https://triangle.tailf8b14c.ts.net/mcp`. It uses the public Convex functions and therefore shares the UI's data and backend invariants.

## Available tools

- `triangle_workspace`: statuses, priorities, projects, areas, labels, and recent updates.
- `triangle_get_execution_path`: given one or more ephemeral objective identifiers, returns their
  complete prerequisite path, work that is ready now, direct blockers, essential issue context,
  and recommended parallel stages. It is read-only and never changes the objectives selected in
  the UI or any other database record.
- Issues and subissues: filter by project, label, status, age, or activity; fetch, create,
  update, assign, claim, change status, close with a durable resolution, and archive.
- Issue collaboration: add comments and typed triage notes, detect activity after a triage
  note, and link research or prototype artifacts.
- Blocking relations: add and remove strict blockers.
- Issues: delete permanently (archive stays the reversible default).
- Labels and issue statuses: create, update, delete, and reorder statuses.
- Projects: list, fetch, create, update every field, delete, publish and edit updates
  (`@area-name` in the body becomes an area mention), and create, edit, delete, and reorder
  areas.
- Project options: create, edit, delete, and reorder statuses, priorities, and attentions,
  including each attention's update cadence.
- Experiments: list, create, edit, change status, and promote to an issue.
- Issue automations: list, create, edit, enable, disable, and delete.
- Views: read and change the display and filter preferences of issues and projects, pinned
  projects, and the sidebar. Saved views no longer exist; these preferences are the views.
- Profile: update the name, avatar, email, and presence.

Uploading issue attachments stays UI-only: it needs a file upload, which MCP clients cannot send.

## Project health

Projects report the health of their last assessment, either an update or a direct change.
Each attention defines how often it expects one (`updateCadenceDays`: «En foco» 7, «A su ritmo»
14, «A la espera» none). When an assessment outlives one cadence, the project shows at risk;
after two, off track. Project tools return that effective `health` with `declaredHealth`,
`daysSinceHealthAssessment`, and `healthIsStale`; publishing an update restarts the clock.

The server intentionally omits teams and initiatives. Triangle is single-user, but it exposes the current personal assignee (`me`) for claiming and assigning work.

## Agent workflow

When an agent is asked to examine or work on an issue or group of issues, it should start with
`triangle_get_execution_path` and pass those issue identifiers as `objectiveIdentifiers`. These
objectives belong only to that invocation. The result is the prepared execution context: begin
with `readyNow`, use `recommendedStages` for safe parallelism, and read `pendingBlockers` and
`reason` before advancing a blocked issue.

```json
{
   "objectiveIdentifiers": ["CIRC-42", "APP-3"],
   "includeCompleted": false
}
```

Use `triangle_get_issue` afterward only when the execution-path response indicates that the
issue's comments, artifacts, resolution, or other detailed history is needed.

## Run locally

```bash
bun run mcp
```

The script loads `.env.local`; `CONVEX_SELF_HOSTED_URL` or `VITE_CONVEX_URL` must point to the Convex deployment. The same server is mounted at `/mcp` using Streamable HTTP.

## Client configuration

Configure clients to use `https://triangle.tailf8b14c.ts.net/mcp` and the server name `triangle`. Restart clients after changing MCP configuration so they discover the new tool names.
