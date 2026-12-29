# Triangle MCP

Triangle includes a remote MCP server at `https://triangle.tailf8b14c.ts.net/mcp`. It uses the public Convex functions and therefore shares the UI's data and backend invariants.

## Available tools

- `triangle_report`: record the outcome of an issue or project in one call. See
  [Reporting work](#reporting-work).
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
- Experiments: list, create, edit, change status, promote to an issue, and delete.
- Issue automations: list, create, edit, enable, disable, and delete.
- Views: read and change the display and filter preferences of issues and projects, pinned
  projects, and the sidebar. Saved views no longer exist; these preferences are the views.
- Documents: list, search by title or body, fetch, create, edit, delete, and link to issues.
- Project repository: connect a GitHub repository so its Markdown appears among the project's
  documents, or disconnect it.
- Profile: update the name, avatar, email, and presence.

Uploading issue attachments stays UI-only: it needs a file upload, which MCP clients cannot send.

## Reporting work

`triangle_report` takes a readable target, so it needs no lookup first, and answers with one line.

- **Issue** (`PON-159`): the summary becomes a comment, the status moves, and a completed issue keeps the summary as its resolution.
- **Project** (slug, key, or name): the summary becomes a dated line in the project's update of the week, created on the first report. It keeps the declared health unless the call sends one, and restarts the health clock.

`humanAction` is «Te toca»: the concrete action only Vicente can take. Home lists it first, and rows and issue detail show it. Closing an issue clears it. `triangle_report` refuses to complete an issue that still has one, unless the call passes `null` because he already did it. Blocked issues keep their rule: they cannot start or complete before their blockers.

Reads are compact: `triangle_list_issues` and `triangle_get_project` return one row per issue without its description, and issue mutations confirm the change instead of echoing the record. `triangle_get_issue` returns everything. `issues:search`, which backs the listing, also feeds the homelab start page (`docker/inicio`), so keep `identifier`, `title`, and `updatedAt` in its rows.

## Documents

A document has one owner. Triangle owns the ones created or imported here, and they can be edited from the UI or through MCP. GitHub owns the ones read from a connected repository: Triangle shows, searches, and links them, and rejects edits and deletions. Change those files in the repository; Triangle reads it again every hour, or when it is connected again.

To replace the body of an existing document, `triangle_save_document` requires the `updatedAt` value returned by `triangle_get_document`. If the document changed in between, the call fails instead of overwriting the newer text.

Public repositories need no credentials, although GitHub then allows only 60 API requests an hour and each read uses two. Private ones need a GitHub token with read-only access to their contents, stored as `GITHUB_DOCS_TOKEN` in the Convex deployment's environment. Infisical keeps the backup in `solo-dev / prod / /triangle/backend`; nothing syncs the two, so replace it in both when it changes.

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
