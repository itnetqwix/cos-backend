export type DatingMessageStatus = 'sent' | 'delivered' | 'read';

export function datingMessageStatus(message: {
  isRead?: boolean | null;
  deliveredAt?: Date | string | null;
}): DatingMessageStatus {
  if (message.isRead) return 'read';
  if (message.deliveredAt) return 'delivered';
  return 'sent';
}
