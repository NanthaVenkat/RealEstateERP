// Test double for next/headers: an in-memory cookie jar the test controls.
const jar = new Map<string, string>();
export const testCookies = { jar, clear: () => jar.clear() };
export async function cookies() {
  return {
    get: (n: string) => (jar.has(n) ? { name: n, value: jar.get(n)! } : undefined),
    set: (n: string, v: string) => void jar.set(n, v),
    delete: (n: string) => void jar.delete(n),
    has: (n: string) => jar.has(n),
  };
}
export async function headers() {
  return new Headers({ "user-agent": "phase1a-test", "x-forwarded-for": "127.0.0.1" });
}
