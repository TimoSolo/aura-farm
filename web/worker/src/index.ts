// The Cloudflare Worker (web/SPEC.md §13). The built app is served by Cloudflare's static assets before this code runs;
// a request reaches it only when no file matches. From milestone W5 it also holds the optional push reminders (§10).

export interface Env {
  ASSETS: Fetcher;
}

export default {
  async fetch(request): Promise<Response> {
    const url = new URL(request.url);
    // Any other page path is the app (it is one page); everything else is simply not here.
    if (request.method === 'GET' && request.headers.get('Accept')?.includes('text/html')) {
      return Response.redirect(new URL('/', url).toString(), 302);
    }
    return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  },
} satisfies ExportedHandler<Env>;
