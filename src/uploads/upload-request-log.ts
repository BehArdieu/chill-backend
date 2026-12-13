import { Logger } from '@nestjs/common';

type LogSink = Pick<Logger, 'log' | 'warn' | 'error'>;

type ReqLike = {
  method: string;
  originalUrl?: string;
  url?: string;
  headers: Record<string, string | string[] | undefined>;
  user?: { id?: unknown };
  socket?: { bytesRead?: number };
};

type ResLike = {
  statusCode: number;
  send: (body?: unknown) => unknown;
  once: (event: string, listener: () => void) => unknown;
  headersSent?: boolean;
};

const MAX_FIELD = 160;

function header(req: ReqLike, name: string) {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

function clip(value: string) {
  const oneLine = value.replace(/\s+/g, ' ').trim();
  return oneLine.length > MAX_FIELD ? `${oneLine.slice(0, MAX_FIELD)}…` : oneLine;
}

/** Type de média sans le boundary, et si un boundary est bien présent (un Content-Type multipart posé à la main n'en a pas). */
export function describeContentType(contentType: string | undefined) {
  if (!contentType) {
    return { type: '-', boundary: false };
  }
  const [type, ...params] = contentType.split(';');
  return {
    type: clip(type.toLowerCase()),
    boundary: params.some((param) => /^\s*boundary=\S+/i.test(param)),
  };
}

/** Code d'erreur lisible dans un corps de réponse JSON de Nest, sans jamais y chercher autre chose. */
export function errorFromBody(body: unknown): { code: string; message: string } | null {
  let parsed: unknown = body;
  if (typeof body === 'string') {
    try {
      parsed = JSON.parse(body);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== 'object') {
    return null;
  }
  const record = parsed as { code?: unknown; error?: unknown; message?: unknown; statusCode?: unknown };
  const code = typeof record.code === 'string' ? record.code : typeof record.error === 'string' ? record.error : null;
  if (!code && typeof record.statusCode !== 'number') {
    return null;
  }
  const message = Array.isArray(record.message) ? record.message.join('; ') : record.message;
  return { code: code ?? '-', message: typeof message === 'string' ? clip(message) : '-' };
}

/**
 * Journalise chaque requête /uploads/* : arrivée, puis résultat (statut, code d'erreur, taille déclarée).
 * Placé en middleware, il voit aussi les refus des guards (401, 503) et de multer (400, 413)
 * qui ne passent jamais par le contrôleur. Ne logge ni le jeton ni le corps du fichier.
 */
export function createUploadRequestLogger(sink: LogSink) {
  return (req: ReqLike, res: ResLike, next: () => void) => {
    const startedAt = Date.now();
    const path = (req.originalUrl ?? req.url ?? '').split('?')[0];
    const contentType = describeContentType(header(req, 'content-type'));
    const declaredSize = header(req, 'content-length') ?? '-';
    const auth = header(req, 'authorization') ? 'present' : 'absent';
    const userAgent = clip(header(req, 'user-agent') ?? '-');
    const target = `${req.method} ${path}`;

    sink.log(
      `upload reçu ${target} auth=${auth} content-type=${contentType.type} boundary=${contentType.boundary ? 'oui' : 'non'} size=${declaredSize} ua="${userAgent}"`,
    );

    let failure: { code: string; message: string } | null = null;
    const send = res.send.bind(res);
    res.send = (body?: unknown) => {
      if (res.statusCode >= 400 && !failure) {
        failure = errorFromBody(body);
      }
      return send(body);
    };

    let finished = false;
    res.once('finish', () => {
      finished = true;
      const status = res.statusCode;
      const user = typeof req.user?.id === 'string' ? req.user.id : '-';
      const error = status >= 400 ? ` error=${failure?.code ?? '-'} message="${failure?.message ?? '-'}"` : '';
      const line = `upload ${target} user=${user} status=${status} size=${declaredSize} auth=${auth}${error} ms=${Date.now() - startedAt}`;
      if (status >= 500) {
        sink.error(line);
      } else if (status >= 400) {
        sink.warn(line);
      } else {
        sink.log(line);
      }
    });
    res.once('close', () => {
      if (!finished) {
        sink.warn(
          `upload ${target} abandonné par le client avant la réponse auth=${auth} reçu=${req.socket?.bytesRead ?? '-'} octets sur size=${declaredSize} ms=${Date.now() - startedAt}`,
        );
      }
    });
    next();
  };
}
