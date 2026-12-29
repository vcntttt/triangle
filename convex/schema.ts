import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import { agentSource, lineChanges } from './agentSource';

// Shared by the schema and the experiment functions so both read the same lifecycle.
export const experimentStatus = v.union(
   v.literal('idea'),
   v.literal('ready'),
   v.literal('running'),
   v.literal('review'),
   v.literal('completed'),
   v.literal('discarded')
);

// Set on the comment that opens a thread.
const resolvedThread = v.object({
   actorId: v.string(),
   source: v.optional(agentSource),
   at: v.number(),
});

export const experimentCategory = v.union(v.literal('prompt'), v.literal('other'));

export default defineSchema({
   projectStatuses: defineTable({
      id: v.string(),
      name: v.string(),
      color: v.string(),
      listPosition: v.optional(v.number()),
      boardPosition: v.optional(v.number()),
      position: v.optional(v.number()),
      deletedAt: v.optional(v.number()),
      createdAt: v.number(),
      updatedAt: v.number(),
   })
      .index('by_option_id', ['id'])
      .index('by_name', ['name'])
      .index('by_list_position', ['listPosition'])
      .index('by_board_position', ['boardPosition']),
   issueStatuses: defineTable({
      id: v.string(),
      name: v.string(),
      color: v.string(),
      position: v.number(),
      type: v.union(v.literal('unstarted'), v.literal('started'), v.literal('completed')),
      deletedAt: v.optional(v.number()),
      createdAt: v.number(),
      updatedAt: v.number(),
   })
      .index('by_option_id', ['id'])
      .index('by_name', ['name'])
      .index('by_position', ['position']),
   projectPriorities: defineTable({
      id: v.string(),
      name: v.string(),
      color: v.string(),
      listPosition: v.optional(v.number()),
      boardPosition: v.optional(v.number()),
      position: v.optional(v.number()),
      deletedAt: v.optional(v.number()),
      createdAt: v.number(),
      updatedAt: v.number(),
   })
      .index('by_option_id', ['id'])
      .index('by_name', ['name'])
      .index('by_list_position', ['listPosition'])
      .index('by_board_position', ['boardPosition']),
   projectAttentions: defineTable({
      id: v.string(),
      name: v.string(),
      color: v.string(),
      // Days between expected project updates; null disables health decay, absent uses the default.
      updateCadenceDays: v.optional(v.union(v.number(), v.null())),
      listPosition: v.optional(v.number()),
      boardPosition: v.optional(v.number()),
      position: v.optional(v.number()),
      deletedAt: v.optional(v.number()),
      createdAt: v.number(),
      updatedAt: v.number(),
   })
      .index('by_option_id', ['id'])
      .index('by_name', ['name'])
      .index('by_list_position', ['listPosition'])
      .index('by_board_position', ['boardPosition']),
   projects: defineTable({
      name: v.string(),
      slug: v.string(),
      key: v.string(),
      source: v.optional(v.union(v.literal('internal'), v.literal('external'))),
      externalUrl: v.optional(v.string()),
      subtitle: v.optional(v.string()),
      description: v.optional(v.string()),
      iconType: v.string(),
      iconValue: v.string(),
      status: v.string(),
      priority: v.string(),
      health: v.optional(v.string()),
      // When health was last declared, by an update or directly; drives health decay.
      healthSetAt: v.optional(v.number()),
      attention: v.optional(v.string()),
      targetDate: v.optional(v.number()),
      createdAt: v.number(),
      updatedAt: v.number(),
   })
      .index('by_slug', ['slug'])
      .index('by_key', ['key'])
      .index('by_updatedAt', ['updatedAt']),
   projectUpdates: defineTable({
      projectId: v.id('projects'),
      health: v.string(),
      attention: v.optional(v.string()),
      body: v.string(),
      areaMentions: v.optional(
         v.array(
            v.object({
               areaId: v.id('projectAreas'),
               start: v.number(),
               end: v.number(),
               name: v.string(),
               color: v.string(),
            })
         )
      ),
      // Monday (YYYY-MM-DD) of the week whose agent reports this update collects.
      reportWeek: v.optional(v.string()),
      createdAt: v.number(),
      updatedAt: v.number(),
   })
      .index('by_project_createdAt', ['projectId', 'createdAt'])
      .index('by_project_reportWeek', ['projectId', 'reportWeek'])
      .index('by_createdAt', ['createdAt']),
   projectAreas: defineTable({
      projectId: v.id('projects'),
      name: v.string(),
      color: v.string(),
      position: v.number(),
      createdAt: v.number(),
      updatedAt: v.number(),
   })
      .index('by_project', ['projectId'])
      .index('by_project_position', ['projectId', 'position']),
   labels: defineTable({
      name: v.string(),
      color: v.string(),
      createdAt: v.number(),
   }).index('by_name', ['name']),
   issueAutomations: defineTable({
      name: v.string(),
      enabled: v.boolean(),
      fromStatus: v.optional(v.string()),
      toStatus: v.string(),
      actions: v.array(
         v.object({
            type: v.literal('removeLabel'),
            labelId: v.id('labels'),
         })
      ),
      templateKey: v.optional(v.string()),
      deletedAt: v.optional(v.number()),
      createdAt: v.number(),
      updatedAt: v.number(),
   })
      .index('by_enabled', ['enabled'])
      .index('by_template_key', ['templateKey']),
   viewerProfiles: defineTable({
      singletonKey: v.string(),
      name: v.string(),
      avatarUrl: v.string(),
      email: v.string(),
      status: v.union(v.literal('online'), v.literal('offline'), v.literal('away')),
      role: v.union(v.literal('Admin'), v.literal('Member'), v.literal('Guest')),
      joinedDate: v.string(),
      createdAt: v.number(),
      updatedAt: v.number(),
   }).index('by_singletonKey', ['singletonKey']),
   viewerPreferences: defineTable({
      singletonKey: v.string(),
      issueView: v.object({
         viewType: v.union(v.literal('list'), v.literal('grid'), v.literal('graph')),
         listMode: v.optional(v.union(v.literal('hierarchy'), v.literal('flat'))),
         objectiveIssueIds: v.optional(v.array(v.string())),
         showEmptyStatuses: v.boolean(),
         hideCompletedIssues: v.boolean(),
         groupBy: v.optional(
            v.union(
               v.literal('status'),
               v.literal('priority'),
               v.literal('project'),
               v.literal('assignee'),
               v.literal('none')
            )
         ),
         orderBy: v.optional(
            v.union(v.literal('priority'), v.literal('created'), v.literal('title'))
         ),
         orderDirection: v.optional(v.union(v.literal('ascending'), v.literal('descending'))),
         showSubissues: v.optional(v.boolean()),
         showEmptyGroups: v.optional(v.boolean()),
         visibleProperties: v.object({
            identifier: v.boolean(),
            labels: v.boolean(),
            project: v.boolean(),
            area: v.optional(v.boolean()),
            dependencies: v.optional(v.boolean()),
            assignee: v.boolean(),
            createdAt: v.boolean(),
         }),
      }),
      issueFilters: v.object({
         status: v.array(v.string()),
         assignee: v.array(v.string()),
         priority: v.array(v.string()),
         labels: v.array(v.string()),
         project: v.array(v.string()),
         area: v.optional(v.array(v.string())),
      }),
      projectView: v.object({
         viewType: v.union(v.literal('list'), v.literal('board')),
         groupBy: v.union(
            v.literal('status'),
            v.literal('priority'),
            v.literal('attention'),
            v.literal('health')
         ),
         showEmptyGroups: v.boolean(),
         visibleProperties: v.object({
            health: v.boolean(),
            priority: v.boolean(),
            lead: v.boolean(),
            targetDate: v.boolean(),
            status: v.boolean(),
            attention: v.optional(v.boolean()),
         }),
      }),
      projectFilters: v.object({
         health: v.array(v.string()),
         priority: v.array(v.string()),
         sort: v.string(),
      }),
      pinnedProjectIds: v.array(v.id('projects')),
      sidebar: v.optional(
         v.object({
            itemOrder: v.array(v.string()),
            hiddenItems: v.array(v.string()),
            collapsedSections: v.array(v.string()),
            showBadges: v.boolean(),
            projectOrder: v.array(v.id('projects')),
         })
      ),
      sidebarOpen: v.boolean(),
      createdAt: v.number(),
      updatedAt: v.number(),
   }).index('by_singletonKey', ['singletonKey']),
   issues: defineTable({
      identifier: v.string(),
      projectIssueNumber: v.optional(v.number()),
      projectId: v.optional(v.id('projects')),
      areaId: v.optional(v.id('projectAreas')),
      parentIssueId: v.optional(v.id('issues')),
      title: v.string(),
      description: v.optional(v.string()),
      status: v.string(),
      priority: v.string(),
      environment: v.optional(v.union(v.literal('development'), v.literal('production'))),
      assigneeId: v.optional(v.string()),
      resolution: v.optional(v.string()),
      resolvedAt: v.optional(v.number()),
      // «Te toca»: the concrete action only the human can take; cleared when the issue closes.
      humanAction: v.optional(v.string()),
      rank: v.string(),
      estimatedHours: v.optional(v.string()),
      dueDate: v.optional(v.number()),
      labelIds: v.array(v.id('labels')),
      createdAt: v.number(),
      updatedAt: v.number(),
   })
      .index('by_identifier', ['identifier'])
      .index('by_project', ['projectId'])
      .index('by_parent_issue', ['parentIssueId'])
      .index('by_rank', ['rank']),
   // Last issue number handed out per identifier key, so deleted numbers are never reused.
   issueCounters: defineTable({
      key: v.string(),
      lastNumber: v.number(),
   }).index('by_key', ['key']),
   issueComments: defineTable({
      issueId: v.id('issues'),
      body: v.string(),
      kind: v.union(v.literal('comment'), v.literal('triage-note')),
      authorId: v.string(),
      source: v.optional(agentSource),
      replyTo: v.optional(v.id('issueComments')),
      resolved: v.optional(resolvedThread),
      createdAt: v.number(),
      updatedAt: v.number(),
   })
      .index('by_issue_createdAt', ['issueId', 'createdAt'])
      .index('by_issue_kind_createdAt', ['issueId', 'kind', 'createdAt']),
   issueActivity: defineTable({
      issueId: v.id('issues'),
      actorId: v.string(),
      source: v.optional(agentSource),
      type: v.string(),
      message: v.string(),
      fromValue: v.optional(v.string()),
      toValue: v.optional(v.string()),
      // The version of the description this change created.
      version: v.optional(v.number()),
      createdAt: v.number(),
   })
      .index('by_issue_createdAt', ['issueId', 'createdAt'])
      .index('by_createdAt', ['createdAt']),
   issueArtifacts: defineTable({
      issueId: v.id('issues'),
      title: v.string(),
      url: v.string(),
      kind: v.union(
         v.literal('research'),
         v.literal('prototype'),
         v.literal('document'),
         v.literal('other')
      ),
      description: v.optional(v.string()),
      createdAt: v.number(),
      updatedAt: v.number(),
   }).index('by_issue_createdAt', ['issueId', 'createdAt']),
   issueAttachments: defineTable({
      issueId: v.id('issues'),
      storageId: v.id('_storage'),
      fileName: v.string(),
      contentType: v.string(),
      size: v.number(),
      createdAt: v.number(),
   }).index('by_issue_createdAt', ['issueId', 'createdAt']),
   issueRelations: defineTable({
      blockerIssueId: v.id('issues'),
      blockedIssueId: v.id('issues'),
      createdAt: v.number(),
   })
      .index('by_blocker', ['blockerIssueId'])
      .index('by_blocked', ['blockedIssueId'])
      .index('by_pair', ['blockerIssueId', 'blockedIssueId']),
   experiments: defineTable({
      title: v.string(),
      description: v.optional(v.string()),
      status: experimentStatus,
      // Optional for rows written before categories; they read as `other`.
      category: v.optional(experimentCategory),
      // The exact text to paste into an agent; description holds the notes around it.
      prompt: v.optional(v.string()),
      projectId: v.optional(v.id('projects')),
      issueId: v.optional(v.id('issues')),
      createdAt: v.number(),
      updatedAt: v.number(),
   }).index('by_updatedAt', ['updatedAt']),
   // Every document has one owner: Triangle, or the Git repository it was read from.
   // The body lives in documentContents so lists never load it.
   documents: defineTable({
      title: v.string(),
      source: v.union(v.literal('triangle'), v.literal('repository')),
      projectId: v.optional(v.id('projects')),
      repositoryFile: v.optional(v.object({ path: v.string(), sha: v.string(), url: v.string() })),
      createdAt: v.number(),
      updatedAt: v.number(),
   })
      .index('by_source_updatedAt', ['source', 'updatedAt'])
      .index('by_project_source_updatedAt', ['projectId', 'source', 'updatedAt'])
      .searchIndex('search_title', { searchField: 'title' }),
   documentContents: defineTable({
      documentId: v.id('documents'),
      body: v.string(),
   })
      .index('by_document', ['documentId'])
      .searchIndex('search_body', { searchField: 'body' }),
   // Self-contained HTML that the body places with `chart:name`. Never rewritten: older versions of
   // the text keep pointing at it.
   documentCharts: defineTable({
      documentId: v.id('documents'),
      name: v.string(),
      html: v.string(),
   }).index('by_document_name', ['documentId', 'name']),
   documentComments: defineTable({
      documentId: v.id('documents'),
      body: v.string(),
      authorId: v.string(),
      source: v.optional(agentSource),
      replyTo: v.optional(v.id('documentComments')),
      resolved: v.optional(resolvedThread),
      revision: v.string(),
      createdAt: v.number(),
   }).index('by_document_createdAt', ['documentId', 'createdAt']),
   // History of the texts people and agents edit; each row belongs to a document or to an issue.
   textVersions: defineTable({
      documentId: v.optional(v.id('documents')),
      issueId: v.optional(v.id('issues')),
      number: v.number(),
      title: v.string(),
      bodyId: v.id('textVersionBodies'),
      actorId: v.string(),
      source: v.optional(agentSource),
      createdAt: v.number(),
      changes: v.optional(lineChanges),
   })
      .index('by_document_number', ['documentId', 'number'])
      .index('by_issue_number', ['issueId', 'number']),
   // Apart from textVersions so a history list never loads the texts.
   textVersionBodies: defineTable({ body: v.string() }),
   documentIssues: defineTable({
      documentId: v.id('documents'),
      issueId: v.id('issues'),
   })
      .index('by_document_issue', ['documentId', 'issueId'])
      .index('by_issue', ['issueId']),
   // Kept apart from projects so a sync does not refresh every query that reads a project.
   projectRepositories: defineTable({
      projectId: v.id('projects'),
      fullName: v.string(),
      status: v.union(v.literal('syncing'), v.literal('ready'), v.literal('error')),
      // What the last sync could not do: the failure, or the files it left out.
      message: v.optional(v.string()),
      syncedAt: v.optional(v.number()),
   }).index('by_project', ['projectId']),
});
