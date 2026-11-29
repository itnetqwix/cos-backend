import { DatingVerificationSession } from '@prisma/client';
import { env } from '../../config/env.js';

export type LivenessOutcome = {
  status: 'PROCESSING' | 'FULFILLED' | 'FAILED';
  reference?: string | null;
  failureReason?: string | null;
};

/**
 * A liveness / identity verification backend. `submit` receives a session whose selfie
 * and liveness clip are already in private storage. `refresh` lets asynchronous providers
 * report a decision; it returns null when nothing changed.
 */
export interface LivenessProvider {
  readonly name: string;
  readonly isDevelopment: boolean;
  submit(session: DatingVerificationSession): Promise<LivenessOutcome>;
  refresh(
    session: DatingVerificationSession,
    now?: Date,
  ): Promise<LivenessOutcome | null>;
}

/** Trained reviewers compare the challenge clip and selfie with profile photos. */
export class ManualReviewLivenessProvider implements LivenessProvider {
  readonly name = 'manual';
  readonly isDevelopment = false;

  async submit(): Promise<LivenessOutcome> {
    return { status: 'PROCESSING' };
  }

  async refresh(): Promise<LivenessOutcome | null> {
    return null;
  }
}

/** Local stand-in that approves a submitted capture after a short delay. Refused in production. */
export class DevelopmentLivenessProvider implements LivenessProvider {
  readonly name = 'dev';
  readonly isDevelopment = true;
  static readonly DECISION_DELAY_MS = 4000;

  constructor(nodeEnv: string = env.NODE_ENV) {
    if (nodeEnv === 'production') {
      throw new Error('The development liveness provider cannot run in production');
    }
  }

  async submit(session: DatingVerificationSession): Promise<LivenessOutcome> {
    return { status: 'PROCESSING', reference: `dev-${session.id}` };
  }

  async refresh(
    session: DatingVerificationSession,
    now = new Date(),
  ): Promise<LivenessOutcome | null> {
    if (!session.submittedAt) return null;
    const elapsed = now.getTime() - session.submittedAt.getTime();
    return elapsed >= DevelopmentLivenessProvider.DECISION_DELAY_MS
      ? { status: 'FULFILLED' }
      : null;
  }
}

const providers = new Map<string, LivenessProvider>();

/** The provider for new sessions. */
export function getLivenessProvider(): LivenessProvider {
  return livenessProviderNamed(env.DATING_LIVENESS_PROVIDER);
}

/** The provider that owns an existing session, so a config change does not orphan it. */
export function livenessProviderNamed(name: string): LivenessProvider {
  const cached = providers.get(name);
  if (cached) return cached;
  const provider =
    name === 'dev'
      ? new DevelopmentLivenessProvider()
      : new ManualReviewLivenessProvider();
  providers.set(name, provider);
  return provider;
}

export function setLivenessProvider(
  name: string,
  provider: LivenessProvider | null,
): void {
  if (provider) providers.set(name, provider);
  else providers.delete(name);
}
