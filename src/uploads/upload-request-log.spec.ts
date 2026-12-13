import { EventEmitter } from 'events';
import { createUploadRequestLogger, describeContentType, errorFromBody } from './upload-request-log';

function harness(headers: Record<string, string> = {}, user?: { id: string }) {
  const lines: Array<{ level: string; text: string }> = [];
  const sink = {
    log: (text: string) => lines.push({ level: 'log', text }),
    warn: (text: string) => lines.push({ level: 'warn', text }),
    error: (text: string) => lines.push({ level: 'error', text }),
  };
  const res: any = new EventEmitter();
  res.statusCode = 200;
  res.send = (body?: unknown) => body;
  const req: any = { method: 'POST', originalUrl: '/uploads/event-image?x=1', headers, user, socket: { bytesRead: 321 } };
  const next = jest.fn();
  createUploadRequestLogger(sink)(req, res, next);
  return { lines, res, req, next };
}

describe('journal des requêtes /uploads', () => {
  it('logge l’arrivée sans jamais exposer le jeton, puis le succès avec user, statut et taille', () => {
    const { lines, res, req, next } = harness({
      authorization: 'Bearer SECRET.TOKEN.VALUE',
      'content-type': 'multipart/form-data; boundary=----abc123',
      'content-length': '2048',
      'user-agent': 'okhttp/4.12',
    });
    expect(next).toHaveBeenCalled();
    req.user = { id: 'user-1' };
    res.statusCode = 201;
    res.send('{"success":true}');
    res.emit('finish');

    expect(lines[0]).toEqual({
      level: 'log',
      text: 'upload reçu POST /uploads/event-image auth=present content-type=multipart/form-data boundary=oui size=2048 ua="okhttp/4.12"',
    });
    expect(lines[1].level).toBe('log');
    expect(lines[1].text).toMatch(/^upload POST \/uploads\/event-image user=user-1 status=201 size=2048 auth=present ms=\d+$/);
    expect(JSON.stringify(lines)).not.toContain('SECRET');
    expect(JSON.stringify(lines)).not.toContain('abc123');
  });

  it('logge un refus de guard avec le code d’erreur et auth=absent', () => {
    const { lines, res } = harness({ 'content-type': 'multipart/form-data; boundary=x' });
    res.statusCode = 401;
    res.send('{"message":"Unauthorized","statusCode":401}');
    res.emit('finish');

    expect(lines[1].level).toBe('warn');
    expect(lines[1].text).toContain('user=- status=401');
    expect(lines[1].text).toContain('auth=absent');
    expect(lines[1].text).toContain('error=- message="Unauthorized"');
  });

  it('logge les codes applicatifs 503, 413, 415 et le 400 de multer, et un 500 en error', () => {
    const cases: Array<[number, string, string, string]> = [
      [503, '{"success":false,"code":"storage_not_configured","message":"non configuré"}', 'storage_not_configured', 'error'],
      [413, '{"statusCode":413,"message":"File too large","error":"Payload Too Large"}', 'Payload Too Large', 'warn'],
      [415, '{"statusCode":415,"message":"Format non supporté","error":"Unsupported Media Type"}', 'Unsupported Media Type', 'warn'],
      [400, '{"statusCode":400,"message":"Unexpected field","error":"Bad Request"}', 'Bad Request', 'warn'],
      [500, '{"statusCode":500,"message":"Internal server error"}', '-', 'error'],
    ];
    for (const [status, body, code, level] of cases) {
      const { lines, res } = harness({ authorization: 'Bearer t' });
      res.statusCode = status;
      res.send(body);
      res.emit('finish');
      expect(lines[1].text).toContain(`status=${status}`);
      expect(lines[1].text).toContain(`error=${code}`);
      expect(lines[1].level).toBe(level);
    }
  });

  it('signale une requête abandonnée par le client, sans second log de résultat', () => {
    const { lines, res } = harness({ 'content-length': '900000' });
    res.emit('close');

    expect(lines).toHaveLength(2);
    expect(lines[1].text).toContain('abandonné par le client');
    expect(lines[1].text).toContain('reçu=321 octets sur size=900000');
  });

  it('ne logge pas d’abandon quand la réponse est partie', () => {
    const { lines, res } = harness();
    res.send('{}');
    res.emit('finish');
    res.emit('close');
    expect(lines).toHaveLength(2);
  });
});

describe('helpers du journal', () => {
  it('décrit le content-type sans le boundary et repère l’absence de boundary', () => {
    expect(describeContentType('multipart/form-data; boundary=----x')).toEqual({ type: 'multipart/form-data', boundary: true });
    expect(describeContentType('multipart/form-data')).toEqual({ type: 'multipart/form-data', boundary: false });
    expect(describeContentType('application/json')).toEqual({ type: 'application/json', boundary: false });
    expect(describeContentType(undefined)).toEqual({ type: '-', boundary: false });
  });

  it('lit code et message dans un corps d’erreur, ignore le reste', () => {
    expect(errorFromBody('{"code":"x","message":["a","b"]}')).toEqual({ code: 'x', message: 'a; b' });
    expect(errorFromBody('<html>')).toBeNull();
    expect(errorFromBody({ ok: true })).toBeNull();
  });
});
