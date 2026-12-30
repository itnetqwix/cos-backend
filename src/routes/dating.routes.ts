import { FastifyInstance } from 'fastify';
import { DatingAuthController } from '../controllers/dating-auth.controller.js';
import { DatingChatController } from '../controllers/dating-chat.controller.js';
import { DatingMatchController } from '../controllers/dating-match.controller.js';
import {
  DatingPhotoController,
  DatingProfileController,
} from '../controllers/dating-profile.controller.js';
import { DatingSafetyController } from '../controllers/dating-safety.controller.js';
import { DatingMembershipController } from '../controllers/dating-membership.controller.js';
import {
  DatingLivenessController,
  DatingOnboardingController,
} from '../controllers/dating-onboarding.controller.js';
import {
  authenticateDating,
  authenticateDatingModerator,
} from '../middleware/dating-auth.middleware.js';
import {
  authCredentialRateLimit,
  datingHandoffExchangeRateLimit,
  datingLikeRateLimit,
  datingMessageRateLimit,
  datingPhoneCodeRateLimit,
  datingPhoneVerifyRateLimit,
  datingPhotoPresignRateLimit,
  datingPlaceSearchRateLimit,
  datingReportRateLimit,
  datingStreamRateLimit,
  datingVerificationStartRateLimit,
} from '../plugins/rate-limit.js';
import {
  adminVerificationQueueSwaggerSchema,
  completeOnboardingSwaggerSchema,
  currentVerificationSwaggerSchema,
  getOnboardingSwaggerSchema,
  handoffExchangeSwaggerSchema,
  handoffPresignSwaggerSchema,
  handoffSubmitSwaggerSchema,
  presignVerificationCaptureSwaggerSchema,
  reversePlaceSwaggerSchema,
  saveOnboardingSwaggerSchema,
  searchPlacesSwaggerSchema,
  sendPhoneCodeSwaggerSchema,
  startVerificationSwaggerSchema,
  submitVerificationCaptureSwaggerSchema,
  verifyPhoneCodeSwaggerSchema,
} from '../schemas/dating-onboarding.schema.js';
import {
  datingLoginSwaggerSchema,
  datingLogoutSwaggerSchema,
  datingRegisterSwaggerSchema,
  datingSessionSwaggerSchema,
} from '../schemas/dating-auth.schema.js';
import {
  adminBanDatingProfileSwaggerSchema,
  adminDatingReportSwaggerSchema,
  adminDatingReportsSwaggerSchema,
  adminResolveDatingReportSwaggerSchema,
  adminVerificationSwaggerSchema,
  blockDatingSwaggerSchema,
  confirmDatingPhotoSwaggerSchema,
  confirmDatingVerificationSwaggerSchema,
  deleteDatingPhotoSwaggerSchema,
  deleteMyDatingProfileSwaggerSchema,
  discoverDatingSwaggerSchema,
  datingStreamSwaggerSchema,
  getDatingPreferencesSwaggerSchema,
  getDatingProfileSwaggerSchema,
  getMatchSwaggerSchema,
  getMyDatingProfileSwaggerSchema,
  likeDatingSwaggerSchema,
  listBlocksSwaggerSchema,
  listDatingConversationsSwaggerSchema,
  listDatingMessagesSwaggerSchema,
  listDatingNotificationsSwaggerSchema,
  listMatchesSwaggerSchema,
  onboardDatingSwaggerSchema,
  passDatingSwaggerSchema,
  patchDatingPreferencesSwaggerSchema,
  patchDatingStatusSwaggerSchema,
  patchMyDatingProfileSwaggerSchema,
  presignDatingChatSwaggerSchema,
  presignDatingPhotoSwaggerSchema,
  presignDatingVerificationSwaggerSchema,
  primaryDatingPhotoSwaggerSchema,
  readAllDatingNotificationsSwaggerSchema,
  readDatingConversationSwaggerSchema,
  readDatingNotificationSwaggerSchema,
  receivedLikesSwaggerSchema,
  reorderDatingPhotosSwaggerSchema,
  reportDatingSwaggerSchema,
  sendDatingMessageSwaggerSchema,
  sentLikesSwaggerSchema,
  unblockDatingSwaggerSchema,
  unmatchSwaggerSchema,
} from '../schemas/dating.schema.js';

export async function registerDatingRoutes(fastify: FastifyInstance): Promise<void> {
  // New array per route. @fastify/rate-limit pushes its hook onto the
  // onRequest array it is given. A shared array copies the photo-presign
  // limiter (10/hour, keyed by IP) onto every dating route.
  const member = () => [authenticateDating];
  const admin = [authenticateDatingModerator];

  fastify.post(
    '/dating/auth/register',
    {
      schema: datingRegisterSwaggerSchema,
      config: { rateLimit: authCredentialRateLimit },
    },
    DatingAuthController.register,
  );
  fastify.post(
    '/dating/auth/login',
    {
      schema: datingLoginSwaggerSchema,
      config: { rateLimit: authCredentialRateLimit },
    },
    DatingAuthController.login,
  );
  fastify.get(
    '/dating/auth/session',
    { schema: datingSessionSwaggerSchema, onRequest: member() },
    DatingAuthController.session,
  );
  fastify.post(
    '/dating/auth/logout',
    { schema: datingLogoutSwaggerSchema, onRequest: member() },
    DatingAuthController.logout,
  );

  fastify.get(
    '/dating/profile/me',
    { schema: getMyDatingProfileSwaggerSchema, onRequest: member() },
    DatingProfileController.getMine,
  );
  fastify.post(
    '/dating/profile/onboarding',
    { schema: onboardDatingSwaggerSchema, onRequest: member() },
    DatingProfileController.onboard,
  );
  fastify.patch(
    '/dating/profile/me',
    { schema: patchMyDatingProfileSwaggerSchema, onRequest: member() },
    DatingProfileController.update,
  );
  fastify.patch(
    '/dating/profile/me/status',
    { schema: patchDatingStatusSwaggerSchema, onRequest: member() },
    DatingProfileController.status,
  );
  fastify.delete(
    '/dating/profile/me',
    { schema: deleteMyDatingProfileSwaggerSchema, onRequest: member() },
    DatingProfileController.remove,
  );
  fastify.get(
    '/dating/profile/:id',
    { schema: getDatingProfileSwaggerSchema, onRequest: member() },
    DatingProfileController.getPublic,
  );

  fastify.post(
    '/dating/photos/presign',
    {
      schema: presignDatingPhotoSwaggerSchema,
      onRequest: member(),
      config: { rateLimit: datingPhotoPresignRateLimit },
    },
    DatingPhotoController.presign,
  );
  fastify.post(
    '/dating/photos',
    { schema: confirmDatingPhotoSwaggerSchema, onRequest: member() },
    DatingPhotoController.confirm,
  );
  fastify.patch(
    '/dating/photos/reorder',
    { schema: reorderDatingPhotosSwaggerSchema, onRequest: member() },
    DatingPhotoController.reorder,
  );
  fastify.patch(
    '/dating/photos/:id/primary',
    { schema: primaryDatingPhotoSwaggerSchema, onRequest: member() },
    DatingPhotoController.primary,
  );
  fastify.delete(
    '/dating/photos/:id',
    { schema: deleteDatingPhotoSwaggerSchema, onRequest: member() },
    DatingPhotoController.remove,
  );

  fastify.get(
    '/dating/preferences',
    { schema: getDatingPreferencesSwaggerSchema, onRequest: member() },
    DatingProfileController.getPreferences,
  );
  fastify.patch(
    '/dating/preferences',
    { schema: patchDatingPreferencesSwaggerSchema, onRequest: member() },
    DatingProfileController.updatePreferences,
  );

  fastify.get(
    '/dating/discover',
    { schema: discoverDatingSwaggerSchema, onRequest: member() },
    DatingMatchController.discover,
  );
  fastify.post(
    '/dating/discover/pass',
    { schema: passDatingSwaggerSchema, onRequest: member() },
    DatingMatchController.pass,
  );
  fastify.post(
    '/dating/discover/rewind',
    { onRequest: member() },
    DatingMembershipController.rewind,
  );
  fastify.get('/dating/membership/plans', DatingMembershipController.catalog);
  fastify.get(
    '/dating/membership',
    { onRequest: member() },
    DatingMembershipController.mine,
  );
  fastify.post(
    '/dating/membership/activate',
    { onRequest: member() },
    DatingMembershipController.activate,
  );
  fastify.get(
    '/dating/saves',
    { onRequest: member() },
    DatingMembershipController.listSaves,
  );
  fastify.post('/dating/saves', { onRequest: member() }, DatingMembershipController.save);
  fastify.delete(
    '/dating/saves/:id',
    { onRequest: member() },
    DatingMembershipController.unsave,
  );
  fastify.post(
    '/dating/likes',
    {
      schema: likeDatingSwaggerSchema,
      onRequest: member(),
      config: { rateLimit: datingLikeRateLimit },
    },
    DatingMatchController.like,
  );
  fastify.get(
    '/dating/likes/received',
    { schema: receivedLikesSwaggerSchema, onRequest: member() },
    DatingMatchController.received,
  );
  fastify.get(
    '/dating/likes/sent',
    { schema: sentLikesSwaggerSchema, onRequest: member() },
    DatingMatchController.sent,
  );
  fastify.get(
    '/dating/matches',
    { schema: listMatchesSwaggerSchema, onRequest: member() },
    DatingMatchController.list,
  );
  fastify.get(
    '/dating/matches/:id',
    { schema: getMatchSwaggerSchema, onRequest: member() },
    DatingMatchController.get,
  );
  fastify.post(
    '/dating/matches/:id/unmatch',
    { schema: unmatchSwaggerSchema, onRequest: member() },
    DatingMatchController.unmatch,
  );

  fastify.get(
    '/dating/conversations',
    { schema: listDatingConversationsSwaggerSchema, onRequest: member() },
    DatingChatController.list,
  );
  fastify.get(
    '/dating/conversations/:id/messages',
    { schema: listDatingMessagesSwaggerSchema, onRequest: member() },
    DatingChatController.messages,
  );
  fastify.post(
    '/dating/conversations/:id/messages',
    {
      schema: sendDatingMessageSwaggerSchema,
      onRequest: member(),
      config: { rateLimit: datingMessageRateLimit },
    },
    DatingChatController.send,
  );
  fastify.post(
    '/dating/conversations/:id/read',
    { schema: readDatingConversationSwaggerSchema, onRequest: member() },
    DatingChatController.read,
  );
  fastify.post(
    '/dating/chat/attachments/presign',
    { schema: presignDatingChatSwaggerSchema, onRequest: member() },
    DatingChatController.presign,
  );
  fastify.get(
    '/dating/chat/stream',
    {
      schema: datingStreamSwaggerSchema,
      onRequest: member(),
      config: { rateLimit: datingStreamRateLimit },
    },
    DatingChatController.stream,
  );

  fastify.post(
    '/dating/blocks',
    { schema: blockDatingSwaggerSchema, onRequest: member() },
    DatingSafetyController.block,
  );
  fastify.delete(
    '/dating/blocks/:id',
    { schema: unblockDatingSwaggerSchema, onRequest: member() },
    DatingSafetyController.unblock,
  );
  fastify.get(
    '/dating/blocks',
    { schema: listBlocksSwaggerSchema, onRequest: member() },
    DatingSafetyController.listBlocks,
  );
  fastify.post(
    '/dating/reports',
    {
      schema: reportDatingSwaggerSchema,
      onRequest: member(),
      config: { rateLimit: datingReportRateLimit },
    },
    DatingSafetyController.report,
  );
  fastify.get(
    '/dating/notifications',
    { schema: listDatingNotificationsSwaggerSchema, onRequest: member() },
    DatingSafetyController.listNotifications,
  );
  fastify.post(
    '/dating/notifications/read-all',
    { schema: readAllDatingNotificationsSwaggerSchema, onRequest: member() },
    DatingSafetyController.readAllNotifications,
  );
  fastify.post(
    '/dating/notifications/:id/read',
    { schema: readDatingNotificationSwaggerSchema, onRequest: member() },
    DatingSafetyController.readNotification,
  );

  fastify.post(
    '/dating/verification/presign',
    { schema: presignDatingVerificationSwaggerSchema, onRequest: member() },
    DatingProfileController.presignVerification,
  );
  fastify.post(
    '/dating/verification',
    { schema: confirmDatingVerificationSwaggerSchema, onRequest: member() },
    DatingProfileController.confirmVerification,
  );

  fastify.get(
    '/dating/onboarding',
    { schema: getOnboardingSwaggerSchema, onRequest: member() },
    DatingOnboardingController.get,
  );
  fastify.put(
    '/dating/onboarding',
    { schema: saveOnboardingSwaggerSchema, onRequest: member() },
    DatingOnboardingController.save,
  );
  fastify.post(
    '/dating/onboarding/complete',
    { schema: completeOnboardingSwaggerSchema, onRequest: member() },
    DatingOnboardingController.complete,
  );
  fastify.post(
    '/dating/onboarding/phone/send',
    {
      schema: sendPhoneCodeSwaggerSchema,
      onRequest: member(),
      config: { rateLimit: datingPhoneCodeRateLimit },
    },
    DatingOnboardingController.sendPhoneCode,
  );
  fastify.post(
    '/dating/onboarding/phone/verify',
    {
      schema: verifyPhoneCodeSwaggerSchema,
      onRequest: member(),
      config: { rateLimit: datingPhoneVerifyRateLimit },
    },
    DatingOnboardingController.verifyPhoneCode,
  );
  fastify.get(
    '/dating/onboarding/places',
    {
      schema: searchPlacesSwaggerSchema,
      onRequest: member(),
      config: { rateLimit: datingPlaceSearchRateLimit },
    },
    DatingOnboardingController.searchPlaces,
  );
  fastify.get(
    '/dating/onboarding/places/reverse',
    {
      schema: reversePlaceSwaggerSchema,
      onRequest: member(),
      config: { rateLimit: datingPlaceSearchRateLimit },
    },
    DatingOnboardingController.reversePlace,
  );

  fastify.post(
    '/dating/verification/sessions',
    {
      schema: startVerificationSwaggerSchema,
      onRequest: member(),
      config: { rateLimit: datingVerificationStartRateLimit },
    },
    DatingLivenessController.start,
  );
  fastify.get(
    '/dating/verification/sessions/current',
    { schema: currentVerificationSwaggerSchema, onRequest: member() },
    DatingLivenessController.current,
  );
  fastify.post(
    '/dating/verification/sessions/:id/presign',
    { schema: presignVerificationCaptureSwaggerSchema, onRequest: member() },
    DatingLivenessController.presign,
  );
  fastify.post(
    '/dating/verification/sessions/:id/submit',
    { schema: submitVerificationCaptureSwaggerSchema, onRequest: member() },
    DatingLivenessController.submit,
  );
  fastify.post(
    '/dating/verification/handoff/exchange',
    {
      schema: handoffExchangeSwaggerSchema,
      config: { rateLimit: datingHandoffExchangeRateLimit },
    },
    DatingLivenessController.exchange,
  );
  fastify.post(
    '/dating/verification/handoff/presign',
    {
      schema: handoffPresignSwaggerSchema,
      config: { rateLimit: datingHandoffExchangeRateLimit },
    },
    DatingLivenessController.handoffPresign,
  );
  fastify.post(
    '/dating/verification/handoff/submit',
    {
      schema: handoffSubmitSwaggerSchema,
      config: { rateLimit: datingHandoffExchangeRateLimit },
    },
    DatingLivenessController.handoffSubmit,
  );

  fastify.get(
    '/admin/dating/verifications',
    { schema: adminVerificationQueueSwaggerSchema, onRequest: admin },
    DatingLivenessController.adminQueue,
  );
  fastify.get(
    '/admin/dating/reports',
    { schema: adminDatingReportsSwaggerSchema, onRequest: admin },
    DatingSafetyController.adminList,
  );
  fastify.get(
    '/admin/dating/reports/:id',
    { schema: adminDatingReportSwaggerSchema, onRequest: admin },
    DatingSafetyController.adminGet,
  );
  fastify.patch(
    '/admin/dating/reports/:id',
    { schema: adminResolveDatingReportSwaggerSchema, onRequest: admin },
    DatingSafetyController.adminResolve,
  );
  fastify.patch(
    '/admin/dating/profiles/:id/ban',
    { schema: adminBanDatingProfileSwaggerSchema, onRequest: admin },
    DatingSafetyController.adminBan,
  );
  fastify.patch(
    '/admin/dating/profiles/:id/verification',
    { schema: adminVerificationSwaggerSchema, onRequest: admin },
    DatingProfileController.reviewVerification,
  );
}
