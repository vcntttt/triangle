/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as crons from "../crons.js";
import type * as documentRecords from "../documentRecords.js";
import type * as documents from "../documents.js";
import type * as experiments from "../experiments.js";
import type * as issueAutomations from "../issueAutomations.js";
import type * as issueStatusOptions from "../issueStatusOptions.js";
import type * as issueStatuses from "../issueStatuses.js";
import type * as issues from "../issues.js";
import type * as labels from "../labels.js";
import type * as liveReferences from "../liveReferences.js";
import type * as projects from "../projects.js";
import type * as reports from "../reports.js";
import type * as repositories from "../repositories.js";
import type * as viewer from "../viewer.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  crons: typeof crons;
  documentRecords: typeof documentRecords;
  documents: typeof documents;
  experiments: typeof experiments;
  issueAutomations: typeof issueAutomations;
  issueStatusOptions: typeof issueStatusOptions;
  issueStatuses: typeof issueStatuses;
  issues: typeof issues;
  labels: typeof labels;
  liveReferences: typeof liveReferences;
  projects: typeof projects;
  reports: typeof reports;
  repositories: typeof repositories;
  viewer: typeof viewer;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
