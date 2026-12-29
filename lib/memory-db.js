// The part of a Convex database the tests need, over plain arrays. Reads return
// copies, as Convex does: code that compares a row with its patch depends on it.
export function memoryDb(tables) {
   const find = (id) =>
      Object.values(tables)
         .flat()
         .find((row) => row._id === id);
   const db = {
      normalizeId: (table, id) => (tables[table]?.some((row) => row._id === id) ? id : null),
      get: async (id) => {
         const row = find(id);
         return row ? { ...row } : null;
      },
      patch: async (id, patch) => void Object.assign(find(id), patch),
      insert: async (table, doc) => {
         const rows = (tables[table] ??= []);
         rows.push({ ...doc, _id: `${table}${rows.length}` });
         return rows.at(-1)._id;
      },
      query(table) {
         let rows = (tables[table] ?? []).map((row) => ({ ...row }));
         const query = {
            withIndex(_, range) {
               const builder = {
                  eq(field, value) {
                     rows = rows.filter((row) => row[field] === value);
                     return builder;
                  },
                  lte(field, value) {
                     rows = rows.filter((row) => row[field] <= value);
                     return builder;
                  },
               };
               range?.(builder);
               return query;
            },
            order: (direction) => ((rows = direction === 'desc' ? rows.toReversed() : rows), query),
            take: async (count) => rows.slice(0, count),
            collect: async () => rows,
            unique: async () => rows[0] ?? null,
            first: async () => rows[0] ?? null,
         };
         return query;
      },
   };
   return db;
}
