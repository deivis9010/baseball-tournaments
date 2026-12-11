import { type ApiProxyEnv, proxyToApi, type ProxyFetch } from '../../edge/api-proxy';

/**
 * Cloudflare Pages Function for every `/api/*` path. Only the context fields it uses are typed here,
 * so the web does not depend on `@cloudflare/workers-types`. The logic lives in `edge/api-proxy.ts`.
 */
interface PagesFunctionContext {
  readonly request: Request;
  readonly env: ApiProxyEnv;
}

// Called through a wrapper, not passed as `fetch`: Workers throw "Illegal invocation" when the global
// fetch is called with an unexpected `this`.
const upstreamFetch: ProxyFetch = (request) => fetch(request);

export const onRequest = (context: PagesFunctionContext): Promise<Response> =>
  proxyToApi(context.request, context.env, upstreamFetch);
