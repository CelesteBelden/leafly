/**
 * Decides whether a request comes from the owner. Locally, "the owner" means a request to
 * localhost: the server binds to 127.0.0.1, and this Host check also blocks DNS-rebinding
 * attacks from web pages. A cloud deployment would swap in a real login (docs/plan.md).
 */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isOwnerRequest(hostHeader: string | null): boolean {
  if (!hostHeader) return false;
  const host = hostHeader.toLowerCase().replace(/:\d+$/, "");
  return LOCAL_HOSTS.has(host);
}
