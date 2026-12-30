/** Pick the other person in a match. Never returns the viewer. */
export function datingPartnerProfile<T extends { id?: string | null }>(
  match: {
    profileLowId?: string | null;
    profileHighId?: string | null;
    profileLow?: T | null;
    profileHigh?: T | null;
  },
  viewerProfileId: string,
): T | null {
  const viewer = String(viewerProfileId);
  const lowId = String(match.profileLow?.id ?? match.profileLowId ?? '');
  const highId = String(match.profileHigh?.id ?? match.profileHighId ?? '');
  const lowIsViewer = lowId === viewer || String(match.profileLowId ?? '') === viewer;
  const highIsViewer = highId === viewer || String(match.profileHighId ?? '') === viewer;

  let partner: T | null = null;
  if (lowIsViewer) partner = match.profileHigh ?? null;
  else if (highIsViewer) partner = match.profileLow ?? null;
  else if (lowId && lowId !== viewer) partner = match.profileLow ?? null;
  else partner = match.profileHigh ?? null;

  if (partner && String(partner.id ?? '') === viewer) {
    partner = lowIsViewer ? (match.profileHigh ?? null) : (match.profileLow ?? null);
    if (partner && String(partner.id ?? '') === viewer) return null;
  }
  return partner;
}
