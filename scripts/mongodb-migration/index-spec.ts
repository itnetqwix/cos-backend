export type IndexSpec = {
  collection: string;
  name: string;
  keys: Record<string, 1 | -1>;
  unique?: boolean;
  partialFilterExpression?: Record<string, unknown>;
  collation?: { locale: string; strength: number };
};

const STRING = { $type: 'string' } as const;
export const CASE_INSENSITIVE = { locale: 'en', strength: 2 } as const;

function unique(
  collection: string,
  name: string,
  keys: Record<string, 1>,
  partialFilterExpression?: Record<string, unknown>,
): IndexSpec {
  return { collection, name, keys, unique: true, partialFilterExpression };
}

function collation(
  collection: string,
  name: string,
  keys: Record<string, 1>,
): IndexSpec {
  return { collection, name, keys, collation: { ...CASE_INSENSITIVE } };
}

export const UNIQUE_INDEXES: IndexSpec[] = [
  unique('users', 'uidx_users_email', { email: 1 }),
  unique('categories', 'uidx_categories_slug', { slug: 1 }),
  unique(
    'contests',
    'uidx_contests_seriesSlug_cycleMonth',
    { seriesSlug: 1, cycleMonth: 1 },
    { seriesSlug: STRING, cycleMonth: STRING },
  ),
  unique(
    'contests',
    'uidx_contests_seriesSlug_template',
    { seriesSlug: 1 },
    { cycleMonth: null, seriesSlug: STRING },
  ),
  unique('submissions', 'uidx_submissions_objectKey', { objectKey: 1 }),
  unique(
    'ratings',
    'uidx_ratings_submissionId_userId',
    { submissionId: 1, userId: 1 },
    { userId: STRING },
  ),
  unique(
    'ratings',
    'uidx_ratings_submissionId_guestVoterId',
    { submissionId: 1, guestVoterId: 1 },
    { guestVoterId: STRING },
  ),
  unique('friendships', 'uidx_friendships_userLowId_userHighId', {
    userLowId: 1,
    userHighId: 1,
  }),
  unique(
    'chat_messages',
    'uidx_chat_messages_attachmentKey',
    { attachmentKey: 1 },
    { attachmentKey: STRING },
  ),
  unique('chat_reads', 'uidx_chat_reads_friendshipId_userId', {
    friendshipId: 1,
    userId: 1,
  }),
  unique(
    'notifications',
    'uidx_notifications_userId_type_submissionId',
    { userId: 1, type: 1, submissionId: 1 },
    { submissionId: STRING },
  ),
  unique('product_types', 'uidx_product_types_slug', { slug: 1 }),
  unique('products', 'uidx_products_brandName_name_productTypeId', {
    brandName: 1,
    name: 1,
    productTypeId: 1,
  }),
  unique('review_categories', 'uidx_review_categories_slug', { slug: 1 }),
  unique('product_reviews', 'uidx_product_reviews_videoObjectKey', {
    videoObjectKey: 1,
  }),
  unique('review_category_scores', 'uidx_review_category_scores_reviewId_categoryId', {
    reviewId: 1,
    categoryId: 1,
  }),
  unique('review_revisions', 'uidx_review_revisions_reviewId_version', {
    reviewId: 1,
    version: 1,
  }),
  unique('password_reset_tokens', 'uidx_password_reset_tokens_tokenHash', {
    tokenHash: 1,
  }),
  unique('email_verification_tokens', 'uidx_email_verification_tokens_tokenHash', {
    tokenHash: 1,
  }),
  unique('zooteer_rooms', 'uidx_zooteer_rooms_code', { code: 1 }),
  unique(
    'zooteer_rooms',
    'uidx_zooteer_rooms_livekitRoomName',
    { livekitRoomName: 1 },
    { livekitRoomName: STRING },
  ),
  unique('zooteer_participants', 'uidx_zooteer_participants_roomId_userId', {
    roomId: 1,
    userId: 1,
  }),
  unique('zooteer_invitations', 'uidx_zooteer_invitations_tokenHash', {
    tokenHash: 1,
  }),
  unique(
    'zooteer_invitations',
    'uidx_zooteer_invitations_one_usable',
    { roomId: 1, inviteeUserId: 1 },
    { acceptedAt: null, revokedAt: null },
  ),
  unique('dating_accounts', 'uidx_dating_accounts_email', { email: 1 }),
  unique(
    'dating_profiles',
    'uidx_dating_profiles_userId',
    { userId: 1 },
    { userId: STRING },
  ),
  unique(
    'dating_profiles',
    'uidx_dating_profiles_accountId',
    { accountId: 1 },
    { accountId: STRING },
  ),
  unique(
    'dating_profiles',
    'uidx_dating_profiles_voiceIntroObjectKey',
    { voiceIntroObjectKey: 1 },
    { voiceIntroObjectKey: STRING },
  ),
  unique(
    'dating_onboarding',
    'uidx_dating_onboarding_userId',
    { userId: 1 },
    { userId: STRING },
  ),
  unique(
    'dating_onboarding',
    'uidx_dating_onboarding_accountId',
    { accountId: 1 },
    { accountId: STRING },
  ),
  unique(
    'dating_onboarding',
    'uidx_dating_onboarding_phoneE164',
    { phoneE164: 1 },
    { phoneE164: STRING },
  ),
  unique(
    'dating_verification_sessions',
    'uidx_dating_verification_sessions_selfieObjectKey',
    { selfieObjectKey: 1 },
    { selfieObjectKey: STRING },
  ),
  unique(
    'dating_verification_sessions',
    'uidx_dating_verification_sessions_clipObjectKey',
    { clipObjectKey: 1 },
    { clipObjectKey: STRING },
  ),
  unique(
    'dating_verification_sessions',
    'uidx_dating_verification_sessions_handoffCodeHash',
    { handoffCodeHash: 1 },
    { handoffCodeHash: STRING },
  ),
  unique(
    'dating_verification_sessions',
    'uidx_dating_verification_sessions_handoffTokenHash',
    { handoffTokenHash: 1 },
    { handoffTokenHash: STRING },
  ),
  unique('dating_photos', 'uidx_dating_photos_objectKey', { objectKey: 1 }),
  unique(
    'dating_photos',
    'uidx_dating_photos_profileId_primary',
    { profileId: 1 },
    { isPrimary: true },
  ),
  unique('dating_preferences', 'uidx_dating_preferences_profileId', {
    profileId: 1,
  }),
  unique('dating_likes', 'uidx_dating_likes_senderProfileId_receiverProfileId', {
    senderProfileId: 1,
    receiverProfileId: 1,
  }),
  unique('dating_matches', 'uidx_dating_matches_profileLowId_profileHighId', {
    profileLowId: 1,
    profileHighId: 1,
  }),
  unique('dating_conversations', 'uidx_dating_conversations_matchId', {
    matchId: 1,
  }),
  unique(
    'dating_messages',
    'uidx_dating_messages_attachmentKey',
    { attachmentKey: 1 },
    { attachmentKey: STRING },
  ),
  unique('dating_blocks', 'uidx_dating_blocks_blockerProfileId_blockedProfileId', {
    blockerProfileId: 1,
    blockedProfileId: 1,
  }),
  unique(
    'potcasts_audition_applications',
    'uidx_potcasts_audition_applications_applicantId_contestId',
    { applicantId: 1, contestId: 1 },
  ),
  unique('potcasts_audition_materials', 'uidx_potcasts_audition_materials_objectKey', {
    objectKey: 1,
  }),
  unique('potcasts_host_eligibilities', 'uidx_potcasts_host_eligibilities_userId', {
    userId: 1,
  }),
  unique(
    'potcasts_host_eligibilities',
    'uidx_potcasts_host_eligibilities_applicationId',
    { applicationId: 1 },
  ),
  unique(
    'potcasts_guest_identities',
    'uidx_potcasts_guest_identities_episodeId_userId',
    { episodeId: 1, userId: 1 },
    { userId: STRING },
  ),
  unique(
    'potcasts_invitations',
    'uidx_potcasts_invitations_guestIdentityId',
    { guestIdentityId: 1 },
    { guestIdentityId: STRING },
  ),
  unique('potcasts_invitations', 'uidx_potcasts_invitations_tokenHash', {
    tokenHash: 1,
  }),
  unique(
    'potcasts_join_requests',
    'uidx_potcasts_join_requests_guestIdentityId',
    { guestIdentityId: 1 },
  ),
  unique('potcasts_join_requests', 'uidx_potcasts_join_requests_invitationId', {
    invitationId: 1,
  }),
  unique(
    'potcasts_join_requests',
    'uidx_potcasts_join_requests_episodeId_active_guest',
    { episodeId: 1 },
    { status: { $in: ['WAITING', 'APPROVED'] } },
  ),
  unique('potcasts_guest_sessions', 'uidx_potcasts_guest_sessions_guestIdentityId', {
    guestIdentityId: 1,
  }),
  unique('potcasts_guest_sessions', 'uidx_potcasts_guest_sessions_tokenHash', {
    tokenHash: 1,
  }),
  unique(
    'potcasts_host_identities',
    'uidx_potcasts_host_identities_episodeId_userId',
    { episodeId: 1, userId: 1 },
    { userId: STRING },
  ),
  unique(
    'potcasts_host_invitations',
    'uidx_potcasts_host_invitations_hostIdentityId',
    { hostIdentityId: 1 },
    { hostIdentityId: STRING },
  ),
  unique('potcasts_host_invitations', 'uidx_potcasts_host_invitations_tokenHash', {
    tokenHash: 1,
  }),
  unique(
    'potcasts_host_invitations',
    'uidx_potcasts_host_invitations_episodeId_open',
    { episodeId: 1 },
    { acceptedAt: null, revokedAt: null },
  ),
  unique(
    'potcasts_host_join_requests',
    'uidx_potcasts_host_join_requests_hostIdentityId',
    { hostIdentityId: 1 },
  ),
  unique(
    'potcasts_host_join_requests',
    'uidx_potcasts_host_join_requests_invitationId',
    { invitationId: 1 },
  ),
  unique(
    'potcasts_host_join_requests',
    'uidx_potcasts_host_join_requests_episodeId_active_host',
    { episodeId: 1 },
    { status: { $in: ['WAITING', 'APPROVED'] } },
  ),
  unique('potcasts_host_sessions', 'uidx_potcasts_host_sessions_hostIdentityId', {
    hostIdentityId: 1,
  }),
  unique('potcasts_host_sessions', 'uidx_potcasts_host_sessions_tokenHash', {
    tokenHash: 1,
  }),
  unique(
    'potcasts_retired_invitation_secrets',
    'uidx_potcasts_retired_invitation_secrets_tokenHash',
    { tokenHash: 1 },
  ),
  unique('potcasts_live_sessions', 'uidx_potcasts_live_sessions_episodeId', {
    episodeId: 1,
  }),
  unique(
    'potcasts_live_sessions',
    'uidx_potcasts_live_sessions_livekitRoomName',
    { livekitRoomName: 1 },
    { livekitRoomName: STRING },
  ),
  unique(
    'potcasts_consents',
    'uidx_potcasts_consents_sessionId_participantKey_consentVersion',
    { sessionId: 1, participantKey: 1, consentVersion: 1 },
  ),
  unique(
    'potcasts_delivery_claims',
    'uidx_potcasts_delivery_claims_episodeId_seat_channel_recipientKey_kind',
    { episodeId: 1, seat: 1, channel: 1, recipientKey: 1, kind: 1 },
  ),
  unique('potcasts_recordings', 'uidx_potcasts_recordings_sessionId', {
    sessionId: 1,
  }),
  unique('potcasts_recordings', 'uidx_potcasts_recordings_episodeId', {
    episodeId: 1,
  }),
  unique(
    'potcasts_recordings',
    'uidx_potcasts_recordings_egressId',
    { egressId: 1 },
    { egressId: STRING },
  ),
  unique('potcasts_recording_events', 'uidx_potcasts_recording_events_eventId', {
    eventId: 1,
  }),
  unique('potcasts_broadcasts', 'uidx_potcasts_broadcasts_sessionId', {
    sessionId: 1,
  }),
  unique('potcasts_broadcasts', 'uidx_potcasts_broadcasts_episodeId', {
    episodeId: 1,
  }),
  unique(
    'potcasts_broadcasts',
    'uidx_potcasts_broadcasts_egressId',
    { egressId: 1 },
    { egressId: STRING },
  ),
  unique('potcasts_broadcast_events', 'uidx_potcasts_broadcast_events_eventId', {
    eventId: 1,
  }),
  unique('comedy_categories', 'uidx_comedy_categories_slug', { slug: 1 }),
  unique(
    'comedy_contents',
    'uidx_comedy_contents_normalizedUrl_active',
    { normalizedUrl: 1 },
    { deletedAt: null },
  ),
  unique('comedy_likes', 'uidx_comedy_likes_contentId_userId', {
    contentId: 1,
    userId: 1,
  }),
];

export const COLLATION_INDEXES: IndexSpec[] = [
  collation('users', 'idxcoll_users_email', { email: 1 }),
  collation('categories', 'idxcoll_categories_name', { name: 1 }),
  collation('review_categories', 'idxcoll_review_categories_name', { name: 1 }),
  collation('products', 'idxcoll_products_brandName_name', {
    brandName: 1,
    name: 1,
  }),
  collation('comedy_categories', 'idxcoll_comedy_categories_name', { name: 1 }),
];

export const ALL_INDEXES: IndexSpec[] = [...UNIQUE_INDEXES, ...COLLATION_INDEXES];
