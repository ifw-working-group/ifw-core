/**
 * Serves a page as Markdown to a client that asks for it, as coding agents do:
 *
 *   curl -H 'Accept: text/markdown' https://ifw-wg.org/reference/spec/
 *
 * The Markdown is a file beside the page, written by scripts/agents.ts. Every
 * other request gets the static file it would get without this Worker, and
 * cloudflare.config.ts only sends it the pages.
 */
export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

/** How much a client wants a type: 0 when it doesn't name it. Wildcards don't count, since every browser sends one. */
function quality(accept: string, type: string): number {
  for (const range of accept.toLowerCase().split(',')) {
    const [name, ...parameters] = range.split(';').map((part) => part.trim());
    if (name !== type) continue;
    const q = parameters.find((parameter) => parameter.startsWith('q='));
    return q ? Number(q.slice(2)) || 0 : 1;
  }
  return 0;
}

export function wantsMarkdown(accept: string | null): boolean {
  const markdown = quality(accept ?? '', 'text/markdown');
  return markdown > 0 && markdown >= quality(accept ?? '', 'text/html');
}

/** The response, marked as one of two that this address has, so that caches keep them apart. */
function varied(response: Response): Response {
  const copy = new Response(response.body, response);
  copy.headers.append('Vary', 'Accept');
  return copy;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const isPage = url.pathname.endsWith('/') && (request.method === 'GET' || request.method === 'HEAD');
    if (isPage && wantsMarkdown(request.headers.get('Accept'))) {
      url.pathname += 'index.md';
      const markdown = await env.ASSETS.fetch(new Request(url, request));
      // 304: the client's copy is still good. Anything else means there is no such page, so it gets the usual 404.
      if (markdown.ok || markdown.status === 304) return varied(markdown);
    }
    return varied(await env.ASSETS.fetch(request));
  },
};
