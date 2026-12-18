import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const PASSWORD_RESET_EMAIL_TIMEOUT_MS = 10_000;

type EmailConfig = { apiKey: string; from: string; endpoint: URL };

@Injectable()
export class PasswordResetMailer {
  constructor(private readonly configService: ConfigService) {}

  getConfig(): EmailConfig {
    const apiKey = this.configService.get<string>('RESEND_API_KEY')?.trim();
    const from = this.configService.get<string>('AUTH_EMAIL_FROM')?.trim();
    const endpointValue =
      this.configService.get<string>('AUTH_EMAIL_API_URL')?.trim() || 'https://api.resend.com/emails';

    let endpoint: URL;
    try {
      endpoint = new URL(endpointValue);
    } catch {
      throw new ServiceUnavailableException('Password reset email is not configured');
    }

    const localHttp = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(endpoint.hostname);
    if (!apiKey || !from || (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && localHttp))) {
      throw new ServiceUnavailableException('Password reset email is not configured');
    }

    return { apiKey, from, endpoint };
  }

  async send(config: EmailConfig, email: string, code: string): Promise<void> {
    const response = await fetch(config.endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        from: config.from,
        to: [email],
        subject: 'Код для відновлення пароля',
        html: `<p>Введіть цей код, щоб змінити пароль:</p><p style="font-size:28px;font-weight:700;letter-spacing:5px">${code}</p><p>Код діє 15 хвилин. Якщо ви не запитували зміну пароля, проігноруйте цей лист.</p>`,
      }),
      signal: AbortSignal.timeout(PASSWORD_RESET_EMAIL_TIMEOUT_MS),
    });

    if (!response.ok) throw new Error('Email provider rejected the request');
  }
}
