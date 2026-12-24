// Convex wraps what a function throws in request details and a stack; people only need the reason.
export function getErrorMessage(error: unknown, fallback: string) {
   if (!(error instanceof Error)) return fallback;
   return error.message.match(/Uncaught Error: (.+)/)?.[1] ?? error.message;
}
