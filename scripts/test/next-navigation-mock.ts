export class RedirectSignal extends Error { constructor(public to: string) { super(`REDIRECT ${to}`); } }
export function redirect(to: string): never { throw new RedirectSignal(to); }
export function notFound(): never { throw new Error("NOT_FOUND"); }
