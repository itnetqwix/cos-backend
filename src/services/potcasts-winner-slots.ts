/**
 * Winner slots in the stored snapshot. Pledge writes `overall.winners` and
 * `categories[].winners`, each item carrying `creatorId`.
 * `tiedCandidates` and `revisions` are not current winners.
 */

function creatorIdsFromSlots(slots: unknown): string[] {
  if (!Array.isArray(slots)) return [];
  const ids: string[] = [];
  for (const slot of slots) {
    if (!slot || typeof slot !== 'object') continue;
    const creatorId = (slot as { creatorId?: unknown }).creatorId;
    if (typeof creatorId === 'string' && creatorId.length > 0) ids.push(creatorId);
  }
  return ids;
}

export function winnerCreatorIds(winnersData: unknown): string[] {
  if (!winnersData || typeof winnersData !== 'object') return [];
  const snapshot = winnersData as {
    overall?: { winners?: unknown };
    categories?: unknown;
    winners?: unknown;
  };
  const ids = [
    ...creatorIdsFromSlots(snapshot.overall?.winners),
    ...creatorIdsFromSlots(snapshot.winners),
  ];
  if (Array.isArray(snapshot.categories)) {
    for (const category of snapshot.categories) {
      if (!category || typeof category !== 'object') continue;
      ids.push(...creatorIdsFromSlots((category as { winners?: unknown }).winners));
    }
  }
  return [...new Set(ids)];
}
