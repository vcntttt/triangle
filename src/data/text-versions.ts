import { convexQuery } from '@convex-dev/react-query';
import { api } from '@convex/_generated/api';

// `target` is a document or issue id.
export function textVersionsQuery(target: string) {
   return convexQuery(api.textVersions.list, { target });
}

export function textVersionQuery(target: string, number: number) {
   return convexQuery(api.textVersions.get, { target, number });
}
