export function likedItemLabel(input: {
  comment?: string | null;
  targetType: string;
  mediaKind?: 'photo' | 'video' | null;
  likedOwnMedia: boolean;
}): string {
  const comment = input.comment?.trim();
  if (comment) return comment;
  if (input.targetType === 'PHOTO') {
    if (input.mediaKind === 'video') {
      return input.likedOwnMedia ? 'Liked your video' : 'Liked their video';
    }
    return input.likedOwnMedia ? 'Liked your photo' : 'Liked their photo';
  }
  return input.likedOwnMedia ? 'Liked your profile' : 'Liked their profile';
}
