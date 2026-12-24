import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();

crons.interval('read project repositories', { hours: 1 }, internal.repositories.syncAll, {});

export default crons;
