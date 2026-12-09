import { ComedyCategoryAdminRepository } from '../repositories/comedy-category-admin.repository.js';
import {
  ComedyCategoryPageQuery,
  CreateComedyCategoryBody,
  UpdateComedyCategoryBody,
} from '../schemas/comedy-category-admin.schema.js';

export class ComedyCategoryAdminService {
  static list(query: ComedyCategoryPageQuery) {
    return ComedyCategoryAdminRepository.list((query.page - 1) * query.limit, query.limit);
  }

  static create(input: CreateComedyCategoryBody) {
    return ComedyCategoryAdminRepository.create(input);
  }

  static update(id: string, input: UpdateComedyCategoryBody) {
    return ComedyCategoryAdminRepository.update(id, input);
  }

  static setStatus(id: string, isActive: boolean) {
    return ComedyCategoryAdminRepository.setStatus(id, isActive);
  }
}
