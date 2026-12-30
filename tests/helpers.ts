import type { HttpGet, HttpResponse } from "../src/http";

export function reply(body: string | Uint8Array, contentType = "text/html; charset=utf-8", status = 200): HttpResponse {
  const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
  return { status, contentType, body: new Uint8Array(bytes).buffer };
}

export const json = (value: unknown, status = 200): HttpResponse =>
  reply(JSON.stringify(value), "application/json", status);

/** Serves the first route whose key the URL starts with; anything else is a 404. */
export function fakeHttp(routes: Record<string, HttpResponse>): { get: HttpGet; calls: string[] } {
  const calls: string[] = [];
  const get: HttpGet = async (url) => {
    calls.push(url);
    const key = Object.keys(routes).find((prefix) => url.startsWith(prefix));
    return key ? (routes[key] as HttpResponse) : reply("", "text/html", 404);
  };
  return { get, calls };
}
