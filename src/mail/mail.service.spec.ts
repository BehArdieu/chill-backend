import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { describeMailError, MailSendError, MailService } from './mail.service';

const ACCOUNT_ID = '0123456789abcdef0123456789abcdef';

const full: Record<string, string> = {
  CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID,
  SMTP_PASS: 'secret-pass',
  MAIL_FROM: 'Lokamp <noreply@lokamp.app>',
};

function configOf(values: Record<string, string | undefined>) {
  return { get: (key: string) => values[key] } as unknown as ConfigService;
}

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe('MailService', () => {
  const fetchMock = jest.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('envoie vers support@lokamp.app via l’API HTTPS Cloudflare', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, { success: true, errors: [], result: { message_id: '<id@lokamp.app>' } }),
    );
    const service = new MailService(configOf(full));

    await expect(service.send({ subject: 'Sujet', text: 'Corps' })).resolves.toBe(true);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/email/sending/send`);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      Authorization: 'Bearer secret-pass',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(String(init.body))).toEqual({
      from: { address: 'noreply@lokamp.app', name: 'Lokamp' },
      to: 'support@lokamp.app',
      subject: 'Sujet',
      text: 'Corps',
    });
  });

  it('n’envoie rien et ne lève pas si une variable manque', async () => {
    const { SMTP_PASS: _pass, ...rest } = full;
    const service = new MailService(configOf(rest));

    await expect(service.send({ subject: 'Sujet', text: 'Corps' })).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(Logger.prototype.warn).toHaveBeenCalledWith(expect.stringContaining('CLOUDFLARE_API_TOKEN'));
    expect(JSON.stringify((Logger.prototype.warn as jest.Mock).mock.calls)).not.toContain('secret-pass');
  });

  it('propage l’échec Cloudflare pour que l’appelant le journalise', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(401, {
        success: false,
        errors: [{ code: 10101, message: 'email.sending.error.authentication.unauthorized' }],
        result: null,
      }),
    );
    const service = new MailService(configOf(full));

    await expect(service.send({ subject: 'Sujet', text: 'Corps' })).rejects.toMatchObject({
      name: 'MailSendError',
      status: 401,
      cfCode: 10101,
      cfMessage: 'email.sending.error.authentication.unauthorized',
    });
  });
});

describe('describeMailError', () => {
  it('résume le statut HTTP et le code Cloudflare sans secret', () => {
    expect(
      describeMailError(
        new MailSendError('email.sending.error.authentication.unauthorized', {
          status: 401,
          cfCode: 10101,
          cfMessage: 'email.sending.error.authentication.unauthorized',
        }),
      ),
    ).toBe(
      'name=MailSendError http=401 cf=10101 cf_message=email.sending.error.authentication.unauthorized message=email.sending.error.authentication.unauthorized',
    );
    expect(describeMailError('nope')).toBe('erreur inconnue');
  });
});
