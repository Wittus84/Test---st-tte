/**
 * Stand-in for express in the browser demo. The server's route files only use Router() with
 * get/post/patch/delete and middleware, so this implements just that, with Express' semantics:
 * handlers run in order, `next()` moves on, and the first response ends the request.
 */
export interface ShimRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
  params: Record<string, string>;
  user?: unknown;
  sessionId?: string;
  ip: string;
  cookies: Record<string, string>;
  get(header: string): string | undefined;
}

export class ShimResponse {
  statusCode = 200;
  body: unknown = undefined;
  sent = false;
  status(code: number) {
    this.statusCode = code;
    return this;
  }
  json(body: unknown) {
    this.body = body;
    this.sent = true;
    return this;
  }
  set() {
    return this;
  }
  cookie() {
    return this;
  }
  clearCookie() {
    return this;
  }
}

type Handler = (req: ShimRequest, res: ShimResponse, next: (err?: unknown) => void) => unknown;
interface Layer {
  method: string | null;
  match: ((path: string) => Record<string, string> | null) | null;
  handlers: (Handler | ShimRouter)[];
}

function compile(pattern: string) {
  const names: string[] = [];
  const re = new RegExp(
    '^' + pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:(\w+)/g, (_, n: string) => (names.push(n), '([^/]+)')) + '/?$',
  );
  return (path: string) => {
    const m = re.exec(path);
    return m ? Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(m[i + 1])])) : null;
  };
}

export class ShimRouter {
  private layers: Layer[] = [];
  private add(method: string | null, path: string | null, handlers: (Handler | ShimRouter)[]) {
    this.layers.push({ method, match: path === null ? null : compile(path), handlers });
    return this;
  }
  get(path: string, ...h: Handler[]) { return this.add('GET', path, h); }
  post(path: string, ...h: Handler[]) { return this.add('POST', path, h); }
  patch(path: string, ...h: Handler[]) { return this.add('PATCH', path, h); }
  delete(path: string, ...h: Handler[]) { return this.add('DELETE', path, h); }
  use(...h: (Handler | ShimRouter)[]) { return this.add(null, null, h); }

  /** Runs the request through the router. Returns true once a response was sent. */
  async handle(req: ShimRequest, res: ShimResponse): Promise<boolean> {
    for (const layer of this.layers) {
      if (layer.method && layer.method !== req.method) continue;
      const params = layer.match ? layer.match(req.path) : {};
      if (!params) continue;
      if (layer.match) req.params = params;
      for (const h of layer.handlers) {
        if (h instanceof ShimRouter) {
          if (await h.handle(req, res)) return true;
          continue;
        }
        let next = false;
        await h(req, res, (err) => {
          if (err) throw err;
          next = true;
        });
        if (res.sent) return true;
        if (!next) return false;
      }
    }
    return false;
  }
}

export function Router() {
  return new ShimRouter();
}

export default { Router };
