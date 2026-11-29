import { timingSafeEqual } from 'node:crypto';
import {
  allowsDevelopmentOtp,
  type DatingDeploymentEnv,
} from '../../config/dating-phone-otp.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/response.js';

/**
 * SMS one-time-code provider. Providers that own the code lifecycle (for example a hosted
 * verify API) return `codeHash: null` from `send` and validate in `check`. Providers that
 * deliver a locally generated code return its hash and compare against it in `check`.
 */
export interface PhoneOtpProvider {
  readonly name: string;
  /** Development providers expose a hint to the client. Real providers never do. */
  readonly developmentHint: string | null;
  send(phoneE164: string): Promise<{ codeHash: string | null }>;
  check(input: {
    phoneE164: string;
    code: string;
    codeHash: string | null;
  }): Promise<boolean>;
}

const DEVELOPMENT_CODE = '0000';

/** Accepts only 0000 and sends nothing. Construction fails in production. */
export class DevelopmentPhoneOtpProvider implements PhoneOtpProvider {
  readonly name = 'dev';
  readonly developmentHint = `Development verification code: ${DEVELOPMENT_CODE}`;

  constructor(deploymentEnv: DatingDeploymentEnv = env.DATING_DEPLOYMENT_ENV) {
    if (!allowsDevelopmentOtp(deploymentEnv)) {
      throw new Error('The development phone OTP provider cannot run in production');
    }
  }

  async send(): Promise<{ codeHash: string | null }> {
    return { codeHash: null };
  }

  async check(input: { code: string }): Promise<boolean> {
    const given = Buffer.from(input.code.padEnd(DEVELOPMENT_CODE.length, ' '));
    const expected = Buffer.from(DEVELOPMENT_CODE);
    return given.length === expected.length && timingSafeEqual(given, expected);
  }
}

export class UnavailablePhoneOtpProvider implements PhoneOtpProvider {
  readonly name = 'none';
  readonly developmentHint = null;

  private unavailable(): never {
    throw new AppError(
      'Phone verification is not available yet. An SMS provider has not been configured.',
      503,
    );
  }

  async send(): Promise<{ codeHash: string | null }> {
    return this.unavailable();
  }

  async check(): Promise<boolean> {
    return this.unavailable();
  }
}

let active: PhoneOtpProvider | null = null;

export function getPhoneOtpProvider(): PhoneOtpProvider {
  if (active) return active;
  active =
    env.DATING_PHONE_OTP_PROVIDER === 'dev'
      ? new DevelopmentPhoneOtpProvider()
      : new UnavailablePhoneOtpProvider();
  return active;
}

/** Tests and future SMS integrations inject a provider here. */
export function setPhoneOtpProvider(provider: PhoneOtpProvider | null): void {
  active = provider;
}
