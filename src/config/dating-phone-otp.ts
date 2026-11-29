export type DatingDeploymentEnv = 'development' | 'staging' | 'production';
export type DatingPhoneOtpProviderName = 'none' | 'dev';

/**
 * Decides which phone OTP provider may run.
 *
 * - `development` (default outside NODE_ENV=production): `dev` unless overridden.
 * - `staging`: must opt in with DATING_PHONE_OTP_PROVIDER=dev; otherwise `none`.
 *   This is the only way to use the development code on a NODE_ENV=production build.
 * - `production` (default when NODE_ENV=production): `dev` is refused.
 */
export function resolveDatingPhoneOtp(input: {
  nodeEnv: string;
  deploymentEnv?: DatingDeploymentEnv;
  provider?: DatingPhoneOtpProviderName;
}): { deploymentEnv: DatingDeploymentEnv; provider: DatingPhoneOtpProviderName } {
  const deploymentEnv =
    input.deploymentEnv ??
    (input.nodeEnv === 'production' ? 'production' : 'development');
  if (input.nodeEnv === 'production' && deploymentEnv === 'development') {
    throw new Error(
      'DATING_DEPLOYMENT_ENV=development is not allowed when NODE_ENV=production. Use "staging" or "production".',
    );
  }
  const provider = input.provider ?? (deploymentEnv === 'development' ? 'dev' : 'none');
  if (provider === 'dev' && deploymentEnv === 'production') {
    throw new Error('DATING_PHONE_OTP_PROVIDER cannot be "dev" in production.');
  }
  return { deploymentEnv, provider };
}

export function allowsDevelopmentOtp(deploymentEnv: DatingDeploymentEnv): boolean {
  return deploymentEnv !== 'production';
}
