import { FastifyReply, FastifyRequest } from 'fastify';
import { HTTP_STATUS } from '../config/constants.js';
import { datingIdParamSchema, datingPageQuerySchema } from '../schemas/dating.schema.js';
import {
  handoffExchangeSchema,
  onboardingSaveSchema,
  phoneSendSchema,
  phoneVerifySchema,
  placeReverseQuerySchema,
  placeSearchQuerySchema,
  verificationPresignSchema,
  verificationStartSchema,
  verificationSubmitSchema,
} from '../schemas/dating-onboarding.schema.js';
import { DatingGeocodeService } from '../services/dating-geocode.service.js';
import { DatingLivenessService } from '../services/dating-liveness.service.js';
import { DatingOnboardingService } from '../services/dating-onboarding.service.js';
import { DatingPhoneService } from '../services/dating-phone.service.js';
import { sendSuccess } from '../utils/response.js';
import { datingActorId, pageOf } from './dating-profile.controller.js';

export const HANDOFF_HEADER = 'x-ripmates-handoff';

function handoffToken(request: FastifyRequest): string | undefined {
  const value = request.headers[HANDOFF_HEADER];
  return Array.isArray(value) ? value[0] : value;
}

export class DatingOnboardingController {
  static async get(request: FastifyRequest, reply: FastifyReply) {
    const data = await DatingOnboardingService.get(datingActorId(request));
    return sendSuccess(reply, data, 'Onboarding retrieved', HTTP_STATUS.OK);
  }

  static async save(request: FastifyRequest, reply: FastifyReply) {
    const body = onboardingSaveSchema.parse(request.body ?? {});
    const data = await DatingOnboardingService.save(datingActorId(request), body);
    return sendSuccess(reply, data, 'Onboarding saved', HTTP_STATUS.OK);
  }

  static async complete(request: FastifyRequest, reply: FastifyReply) {
    const data = await DatingOnboardingService.complete(datingActorId(request));
    return sendSuccess(reply, data, 'Onboarding completed', HTTP_STATUS.OK);
  }

  static async sendPhoneCode(request: FastifyRequest, reply: FastifyReply) {
    const body = phoneSendSchema.parse(request.body ?? {});
    const data = await DatingPhoneService.sendCode(datingActorId(request), body.phone);
    return sendSuccess(reply, data, 'Verification code sent', HTTP_STATUS.OK);
  }

  static async verifyPhoneCode(request: FastifyRequest, reply: FastifyReply) {
    const body = phoneVerifySchema.parse(request.body ?? {});
    const data = await DatingPhoneService.verifyCode(datingActorId(request), body.code);
    return sendSuccess(reply, data, 'Phone verified', HTTP_STATUS.OK);
  }

  static async searchPlaces(request: FastifyRequest, reply: FastifyReply) {
    const query = placeSearchQuerySchema.parse(request.query ?? {});
    const data = await DatingGeocodeService.search(query.q);
    return sendSuccess(reply, { items: data }, 'Places retrieved', HTTP_STATUS.OK);
  }

  static async reversePlace(request: FastifyRequest, reply: FastifyReply) {
    const query = placeReverseQuerySchema.parse(request.query ?? {});
    const data = await DatingGeocodeService.reverse(query.lat, query.lng);
    return sendSuccess(reply, { place: data }, 'Place retrieved', HTTP_STATUS.OK);
  }
}

export class DatingLivenessController {
  static async start(request: FastifyRequest, reply: FastifyReply) {
    const body = verificationStartSchema.parse(request.body ?? {});
    const data = await DatingLivenessService.start(datingActorId(request), body);
    return sendSuccess(reply, data, 'Verification started', HTTP_STATUS.CREATED);
  }

  static async current(request: FastifyRequest, reply: FastifyReply) {
    const data = await DatingLivenessService.current(datingActorId(request));
    return sendSuccess(reply, data, 'Verification status retrieved', HTTP_STATUS.OK);
  }

  static async presign(request: FastifyRequest, reply: FastifyReply) {
    const { id } = datingIdParamSchema.parse(request.params);
    const body = verificationPresignSchema.parse(request.body ?? {});
    const data = await DatingLivenessService.presign(datingActorId(request), id, body);
    return sendSuccess(reply, data, 'Upload URL created', HTTP_STATUS.OK);
  }

  static async submit(request: FastifyRequest, reply: FastifyReply) {
    const { id } = datingIdParamSchema.parse(request.params);
    const body = verificationSubmitSchema.parse(request.body ?? {});
    const data = await DatingLivenessService.submit(datingActorId(request), id, body);
    return sendSuccess(reply, data, 'Verification submitted', HTTP_STATUS.OK);
  }

  static async exchange(request: FastifyRequest, reply: FastifyReply) {
    const body = handoffExchangeSchema.parse(request.body ?? {});
    const data = await DatingLivenessService.exchangeHandoffCode(body.code);
    reply.header('Cache-Control', 'no-store');
    return sendSuccess(reply, data, 'Verification link opened', HTTP_STATUS.OK);
  }

  static async handoffPresign(request: FastifyRequest, reply: FastifyReply) {
    const body = verificationPresignSchema.parse(request.body ?? {});
    const data = await DatingLivenessService.handoffPresign(handoffToken(request), body);
    return sendSuccess(reply, data, 'Upload URL created', HTTP_STATUS.OK);
  }

  static async handoffSubmit(request: FastifyRequest, reply: FastifyReply) {
    const body = verificationSubmitSchema.parse(request.body ?? {});
    const data = await DatingLivenessService.handoffSubmit(handoffToken(request), body);
    return sendSuccess(reply, data, 'Verification submitted', HTTP_STATUS.OK);
  }

  static async adminQueue(request: FastifyRequest, reply: FastifyReply) {
    const query = pageOf(datingPageQuerySchema.parse(request.query ?? {}));
    const data = await DatingLivenessService.reviewQueue(query.page, query.limit);
    return sendSuccess(reply, data, 'Verification queue retrieved', HTTP_STATUS.OK);
  }
}
