import { ComedyLikeRepository, ComedyLikeResult } from '../repositories/comedy-like.repository.js';

export class ComedyLikeService {
  static like(contentId: string, userId: string): Promise<ComedyLikeResult> {
    return ComedyLikeRepository.like(contentId, userId);
  }

  static unlike(contentId: string, userId: string): Promise<ComedyLikeResult> {
    return ComedyLikeRepository.unlike(contentId, userId);
  }
}
