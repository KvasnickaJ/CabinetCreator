import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

interface PortalBridgeModule {
  getPortalSessionStatus: () => Promise<Record<string, unknown>>;
  launchPortalSession: () => Promise<Record<string, unknown>>;
  closePortalSession: () => Promise<Record<string, unknown>>;
  readPortalOrderState: (explicitOrderId?: string) => Promise<Record<string, unknown>>;
  uploadOrderToPortal: (
    payload: Record<string, unknown>,
    options?: Record<string, unknown>,
    onProgress?: (event: Record<string, unknown>) => void,
  ) => Promise<Record<string, unknown>>;
}

interface NodeMiddlewareReq {
  url?: string;
  method?: string;
  on: (event: string, listener: (arg: unknown) => void) => void;
}

interface NodeMiddlewareRes {
  statusCode: number;
  headersSent: boolean;
  writableEnded: boolean;
  setHeader: (name: string, value: string) => void;
  write: (chunk: string) => void;
  end: (body?: string) => void;
}

function createPortalBridgeDevPlugin(): Plugin {
  let bridgePromise: Promise<PortalBridgeModule> | null = null;
  const cacheBust = Date.now();

  const loadBridge = (rootDir: string): Promise<PortalBridgeModule> => {
    if (!bridgePromise) {
      const normalizedRoot = rootDir.replace(/\\/g, '/').replace(/\/?$/, '/');
      const filePrefix = normalizedRoot.startsWith('/') ? 'file://' : 'file:///';
      const moduleUrl = `${new URL('scripts/portal-bridge.mjs', `${filePrefix}${normalizedRoot}`).href}?v=${cacheBust}`;
      bridgePromise = (import(/* @vite-ignore */ moduleUrl) as Promise<PortalBridgeModule>).catch(
        (err) => {
          bridgePromise = null;
          throw err;
        },
      );
    }
    return bridgePromise;
  };

  return {
    name: 'truhlarske-prirezy-portal-bridge',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__portal', (rawReq, rawRes, next) => {
        const req = rawReq as unknown as NodeMiddlewareReq;
        const res = rawRes as unknown as NodeMiddlewareRes;
        const reqPath = (req.url ?? '/').split('?')[0];
        const method = (req.method ?? 'GET').toUpperCase();

        const sendJson = (statusCode: number, body: unknown) => {
          res.statusCode = statusCode;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(body));
        };

        const readJsonBody = (): Promise<Record<string, unknown>> =>
          new Promise((resolve, reject) => {
            let raw = '';
            req.on('data', (chunk) => {
              raw += String(chunk);
            });
            req.on('end', () => {
              if (!raw.trim()) {
                resolve({});
                return;
              }
              try {
                resolve(JSON.parse(raw) as Record<string, unknown>);
              } catch {
                reject(new Error('Neplatný JSON v těle požadavku.'));
              }
            });
            req.on('error', (err) => {
              reject(err instanceof Error ? err : new Error(String(err)));
            });
          });

        const handle = async () => {
          const bridge = await loadBridge(server.config.root);

          if (method === 'GET' && reqPath === '/status') {
            const status = await bridge.getPortalSessionStatus();
            sendJson(200, status);
            return;
          }

          if (method === 'POST' && reqPath === '/launch') {
            const status = await bridge.launchPortalSession();
            sendJson(200, status);
            return;
          }

          if (method === 'POST' && reqPath === '/close') {
            const result = await bridge.closePortalSession();
            sendJson(200, result);
            return;
          }

          if (method === 'POST' && reqPath === '/verify') {
            const body = await readJsonBody();
            const explicitOrderId =
              typeof body.idZakazka === 'string' ? body.idZakazka : undefined;
            const readBack = await bridge.readPortalOrderState(explicitOrderId);
            sendJson(200, { ok: true, readBack });
            return;
          }

          if (method === 'POST' && reqPath === '/upload') {
            const body = await readJsonBody();
            const payload = (body.payload ?? {}) as Record<string, unknown>;
            const options = {
              mode: body.mode === 'existing' ? 'existing' : 'new',
              idZakazka: typeof body.idZakazka === 'string' ? body.idZakazka : undefined,
              orderName: typeof body.orderName === 'string' ? body.orderName : undefined,
              includeHardware: body.includeHardware !== false,
            };

            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('X-Content-Type-Options', 'nosniff');

            const writeLine = (obj: Record<string, unknown>) => {
              if (!res.writableEnded) {
                res.write(`${JSON.stringify(obj)}\n`);
              }
            };

            try {
              const result = await bridge.uploadOrderToPortal(payload, options, (ev) => {
                writeLine(ev);
              });
              writeLine({ type: 'complete', ...result });
            } catch (err) {
              writeLine({
                type: 'error',
                message: err instanceof Error ? err.message : String(err),
              });
            } finally {
              res.end();
            }
            return;
          }

          next();
        };

        handle().catch((err) => {
          const message = err instanceof Error ? err.message : String(err);
          if (!res.headersSent) {
            sendJson(500, { ok: false, error: message });
          } else if (!res.writableEnded) {
            res.end();
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), createPortalBridgeDevPlugin()],
});
