import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport } from 'nodemailer';
import { describeMailError, MailService } from './mail.service';

jest.mock('nodemailer', () => ({
  createTransport: jest.fn(),
}));

const createTransportMock = createTransport as jest.MockedFunction<typeof createTransport>;

const full: Record<string, string> = {
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: '587',
  SMTP_USER: 'reports',
  SMTP_PASS: 'secret-pass',
  MAIL_FROM: 'Lokamp <noreply@lokamp.app>',
};

function configOf(values: Record<string, string | undefined>) {
  return { get: (key: string) => values[key] } as unknown as ConfigService;
}

describe('MailService', () => {
  const sendMail = jest.fn();

  beforeEach(() => {
    sendMail.mockReset();
    createTransportMock.mockReset();
    createTransportMock.mockReturnValue({ sendMail } as never);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('envoie vers support@lokamp.app avec l’expéditeur configuré', async () => {
    sendMail.mockResolvedValue({ messageId: '1' });
    const service = new MailService(configOf(full));

    await expect(service.send({ subject: 'Sujet', text: 'Corps' })).resolves.toBe(true);

    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.example.com',
        port: 587,
        secure: false,
        auth: { user: 'reports', pass: 'secret-pass' },
      }),
    );
    expect(sendMail).toHaveBeenCalledWith({
      from: 'Lokamp <noreply@lokamp.app>',
      to: 'support@lokamp.app',
      subject: 'Sujet',
      text: 'Corps',
    });
  });

  it('n’envoie rien et ne lève pas si une variable manque', async () => {
    const { SMTP_PASS: _pass, ...rest } = full;
    const service = new MailService(configOf(rest));

    await expect(service.send({ subject: 'Sujet', text: 'Corps' })).resolves.toBe(false);
    expect(createTransportMock).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
    expect(Logger.prototype.warn).toHaveBeenCalledWith(expect.stringContaining('SMTP_PASS'));
    expect(JSON.stringify((Logger.prototype.warn as jest.Mock).mock.calls)).not.toContain('secret-pass');
  });

  it('propage l’échec SMTP pour que l’appelant le journalise', async () => {
    sendMail.mockRejectedValue(Object.assign(new Error('Invalid login'), { code: 'EAUTH', responseCode: 535 }));
    const service = new MailService(configOf(full));

    await expect(service.send({ subject: 'Sujet', text: 'Corps' })).rejects.toThrow('Invalid login');
  });
});

describe('describeMailError', () => {
  it('résume le nom, le code et le message', () => {
    expect(describeMailError(Object.assign(new Error('Invalid login'), { code: 'EAUTH', responseCode: 535 }))).toBe(
      'name=Error code=EAUTH smtp=535 message=Invalid login',
    );
    expect(describeMailError('nope')).toBe('erreur inconnue');
  });
});
