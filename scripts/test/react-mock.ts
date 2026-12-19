// React's cache() only memoises inside a request; in tests make it a pass-through.
export const cache = <T extends (...a: never[]) => unknown>(fn: T) => fn;
