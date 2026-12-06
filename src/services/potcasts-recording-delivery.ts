import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { VIDEO_CONSTRAINTS } from '../config/constants.js';
import { env } from '../config/env.js';
import { AppError, ValidationError } from '../utils/response.js';
import { HTTP_STATUS } from '../config/constants.js';

/**
 * Private recording key. One object per attempt. No public ACL is set by this path.
 * The replay TTL is not a frozen product rule. It uses the existing presign lifetime.
 */
const KEY_PATTERN = /^potcasts\/recordings\/[A-Za-z0-9-]{6,64}\/\d+\.mp4$/;

export function isPotcastsRecordingObjectKey(objectKey: string): boolean {
  return KEY_PATTERN.test(objectKey);
}

export function potcastsRecordingObjectKey(sessionId: string, attempt: number): string {
  const key = `potcasts/recordings/${sessionId}/${attempt}.mp4`;
  if (!isPotcastsRecordingObjectKey(key)) {
    throw new ValidationError('Recording file is not available');
  }
  return key;
}

export interface SignedReplay {
  url: string;
  expiresInSeconds: number;
}

export interface RecordingDeliverySigner {
  sign(objectKey: string): Promise<SignedReplay>;
}

class S3RecordingDelivery implements RecordingDeliverySigner {
  async sign(objectKey: string): Promise<SignedReplay> {
    if (!isPotcastsRecordingObjectKey(objectKey)) {
      throw new ValidationError('Recording file is not available');
    }
    if (!env.AWS_REGION.trim() || !env.AWS_S3_BUCKET.trim()) {
      throw new AppError(
        'Recording delivery is not configured',
        HTTP_STATUS.SERVICE_UNAVAILABLE,
      );
    }
    const expiresInSeconds = VIDEO_CONSTRAINTS.PRESIGN_EXPIRES_SECONDS;
    const client =
      env.AWS_ACCESS_KEY_ID.trim() && env.AWS_SECRET_ACCESS_KEY.trim()
        ? new S3Client({
            region: env.AWS_REGION,
            credentials: {
              accessKeyId: env.AWS_ACCESS_KEY_ID,
              secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
            },
          })
        : new S3Client({ region: env.AWS_REGION });
    const url = await getSignedUrl(
      client,
      new GetObjectCommand({
        Bucket: env.AWS_S3_BUCKET,
        Key: objectKey,
      }),
      { expiresIn: expiresInSeconds },
    );
    return { url, expiresInSeconds };
  }
}

let override: RecordingDeliverySigner | null = null;

export function setRecordingDeliverySigner(next: RecordingDeliverySigner | null): void {
  override = next;
}

export function recordingDeliverySigner(): RecordingDeliverySigner {
  if (override) return override;
  return new S3RecordingDelivery();
}
