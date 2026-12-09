import type { IncomingMessage, ServerResponse } from 'http';
import { createApiApp } from './app';

let cachedApp: ReturnType<typeof createApiApp> | null = null;

export default function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    if (!cachedApp) {
      cachedApp = createApiApp();
    }

    const rawUrl = req.url || '/';
    if (rawUrl.startsWith('/api/index')) {
      const parsed = new URL(rawUrl, 'http://localhost');
      const vpath = parsed.searchParams.get('__vpath');
      if (vpath) {
        parsed.searchParams.delete('__vpath');
        const qs = parsed.searchParams.toString();
        req.url = qs ? `${vpath}?${qs}` : vpath;
      }
    }

    return cachedApp(
      req as Parameters<typeof cachedApp>[0],
      res as Parameters<typeof cachedApp>[1],
    );
  } catch (err) {
    console.error('[EduZone Serverless API Error]', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    res.end(
      JSON.stringify({
        error:
          err instanceof Error
            ? err.message
            : 'Terjadi kesalahan internal pada server API.',
      }),
    );
  }
}
