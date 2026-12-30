export interface HttpResponse {
  status: number;
  contentType: string;
  body: ArrayBuffer;
}

export type HttpGet = (url: string, headers?: Record<string, string>) => Promise<HttpResponse>;

/** Decodes a body using the charset from the header or the page itself (older Korean sites use EUC-KR). */
export function decodeText(response: HttpResponse): string {
  const head = new TextDecoder("latin1").decode(response.body.slice(0, 2048));
  const charset =
    /charset=["']?([\w-]+)/i.exec(response.contentType)?.[1] ??
    /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1] ??
    "utf-8";
  try {
    return new TextDecoder(charset).decode(response.body);
  } catch {
    return new TextDecoder().decode(response.body);
  }
}
