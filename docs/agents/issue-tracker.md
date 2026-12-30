# Issue Tracker

## Provider

Use the connected `triangle` MCP server. It controls the same personal Triangle instance shown by this repository's UI.

Report outcomes with `triangle_report`: it takes `TRI-12` or a project name and needs no lookup. When an issue needs Vicente, leave it in `technical-review` with `humanAction`; `ready-for-human` is retired.

Issue, project, area, and document tools accept human-readable identifiers (`TRI-12`), project slugs/keys/names (`triangle`, `TRI`), and area names directly—no prior `triangle_workspace` or `triangle_get_issue` lookup is needed just to resolve IDs. Call `triangle_workspace` only when you need to discover unknown projects, custom statuses, or label names.

## Capabilities

- Issues: filter by label, status, age, and activity; read, create, update, assign, claim,
  close with a durable resolution, archive, and organize as subissues.
- Authorship: writes to issues and documents carry `source` with your agent, model, effort, and T3 Code thread. A hook fills it in Claude Code and Codex; if a call fails for lack of it, repeat it with your real data.
- Writing documents: the title names the subject, and the body is an article that starts with its content. Triangle already records and shows the author, model, thread, and dates, so leave them out of both. Drop what only made sense in the chat: greetings, setup status, and offers of next steps. One study is one document: when a new round corrects or extends an earlier one, edit that document instead of adding another; its history keeps the previous text.
- Screenshots: embed them with `![What it shows](url)` next to the text that explains them; a list of links hides them. Put phone captures side by side in a one-row table. Clicking any of them opens it with zoom.
- Review notes: `triangle_save_document` answers with `Review:` lines when it finds images left as links, a repeated title or date, or a similar document in the project. The document is already saved; fix what applies and ignore a note that does not.
- Charts: pass the HTML of each chart in `charts` and place it with `![What it shows](chart:name)`. Use the T3 Code theme variables (`--chart-1`, `--foreground`, `--border`) and no external files. Say in the text what the chart shows; to read its data, pass its name as `chart` to `triangle_get_document`. A name is final; a corrected chart takes a new one.
- Reviewing documents: give your opinion with `triangle_comment_document` instead of editing someone else's text, answer with `replyTo`, and read who changed what with `triangle_get_history`.
- Collaboration: add comments or typed triage notes, detect activity after a triage note,
  and link research, prototype, document, or other artifacts.
- Blocking relations: inspect `blockedBy` and `blocks`, add blockers, and remove blockers. Relations cannot form cycles. A blocked issue cannot enter `in-progress`, `technical-review`, or `completed` until every blocker is `completed`.
- Subissues: create with `parentIssueId` or update the parent. Hierarchy and blocking order are independent.
- Projects: list, read, create, update, and publish health updates.
- Areas: list, create, update, delete, and assign to issues. An area belongs to one project.
- Labels: list, create, update, delete, and assign to issues.
- Issue statuses: list, create, update, and delete when unused. `completed` is required by blocking semantics.
- Workspace context: projects, areas, labels, issue/project statuses, priorities, and recent updates.

Triangle is intentionally a personal tracker. It has no teams, initiatives, or external pull-request triage; assignment is limited to the current personal user.

## Planning workflow

Use Triangle as the record of planned work and `docs/` as the record of long-lived context and decisions. Publish specs as detailed issues, associate the relevant project and area, and create durable taxonomy through `triangle_create_label`. Represent execution order with blocking relations instead of prose-only dependency notes.

Use status IDs from `triangle_workspace`. A typical lifecycle is `backlog` → `to-do` → `in-progress` → `technical-review` → `completed`; use `paused` when work cannot advance. Archive only work that should leave normal views.
