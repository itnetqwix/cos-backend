import { ComedyModerationRepository } from '../repositories/comedy-moderation.repository.js';
import {
  ComedyCatalogQuery,
  ComedyModerationPageQuery,
} from '../schemas/comedy-moderation.schema.js';

export class ComedyModerationService {
  static catalog(query: ComedyCatalogQuery) {
    return ComedyModerationRepository.catalog({
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      q: query.q,
      status: query.status,
      category: query.category,
    });
  }

  static queue(query: ComedyModerationPageQuery) {
    return ComedyModerationRepository.queue((query.page - 1) * query.limit, query.limit);
  }

  static review(id: string) {
    return ComedyModerationRepository.review(id);
  }

  static history(id: string, query: ComedyModerationPageQuery) {
    return ComedyModerationRepository.history(
      id,
      (query.page - 1) * query.limit,
      query.limit,
    );
  }

  static approve(id: string, actorId: string, note?: string) {
    return ComedyModerationRepository.approve(id, actorId, note);
  }

  static reject(id: string, actorId: string, reason: string) {
    return ComedyModerationRepository.reject(id, actorId, reason);
  }

  static publish(id: string, actorId: string) {
    return ComedyModerationRepository.publish(id, actorId);
  }

  static unpublish(id: string, actorId: string) {
    return ComedyModerationRepository.unpublish(id, actorId);
  }

  static feature(id: string, actorId: string) {
    return ComedyModerationRepository.feature(id, actorId);
  }

  static remove(id: string, actorId: string) {
    return ComedyModerationRepository.remove(id, actorId);
  }

  static unfeature(id: string, actorId: string) {
    return ComedyModerationRepository.unfeature(id, actorId);
  }
}
