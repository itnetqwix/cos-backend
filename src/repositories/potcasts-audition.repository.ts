import { randomUUID } from 'node:crypto';
import { PotcastsAuditionStatus } from '@prisma/client';
import { withMongoTransaction } from '../utils/mongo-tx.js';
import { potCol, potId, userBrief } from './potcasts-mongo.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PotcastsApplicationRecord = any;

async function hydrate(id: string): Promise<PotcastsApplicationRecord | null> {
  const row = await (await potCol('potcasts_audition_applications')).findOne({ _id: id });
  if (!row) return null;
  const [materials, audits, applicant, contest, eligibility] = await Promise.all([
    (await potCol('potcasts_audition_materials'))
      .find({ applicationId: id })
      .sort({ createdAt: 1 })
      .toArray(),
    (await potCol('potcasts_audition_audits'))
      .find({ applicationId: id })
      .sort({ createdAt: 1 })
      .toArray(),
    userBrief(String(row.applicantId)),
    (await potCol('contests')).findOne({ _id: row.contestId }),
    (await potCol('potcasts_host_eligibilities')).findOne({ applicationId: id }),
  ]);
  return {
    ...potId(row),
    materials: materials.map((item) => potId(item)),
    audits: audits.map((item) => potId(item)),
    applicant,
    contest: contest
      ? {
          id: String(contest._id),
          title: contest.title,
          isWinnersFinalized: contest.isWinnersFinalized,
          winnersFinalizedAt: contest.winnersFinalizedAt ?? null,
        }
      : null,
    eligibility: eligibility ? potId(eligibility) : null,
  };
}

export class PotcastsAuditionRepository {
  static async listFinalizedContests() {
    const rows = await (
      await potCol('contests')
    )
      .find({ isWinnersFinalized: true })
      .toArray();
    return rows.map((row) => ({
      id: String(row._id),
      title: row.title,
      isWinnersFinalized: row.isWinnersFinalized,
      winnersFinalizedAt: row.winnersFinalizedAt ?? null,
      winnersData: row.winnersData ?? null,
    }));
  }

  static async listForApplicant(applicantId: string) {
    const rows = await (
      await potCol('potcasts_audition_applications')
    )
      .find({ applicantId })
      .sort({ createdAt: -1 })
      .toArray();
    const hydrated = await Promise.all(rows.map((row) => hydrate(String(row._id))));
    return hydrated.filter((row) => row !== null);
  }

  static async listNotices(userId: string) {
    const rows = await (
      await potCol('potcasts_audition_notices')
    )
      .find({ userId })
      .sort({ createdAt: -1 })
      .toArray();
    return rows.map((row) => potId(row));
  }

  static async findByApplicantContest(applicantId: string, contestId: string) {
    const row = await (
      await potCol('potcasts_audition_applications')
    ).findOne({
      applicantId,
      contestId,
    });
    return row ? hydrate(String(row._id)) : null;
  }

  static findById(id: string) {
    return hydrate(id);
  }

  static async hasEligibility(userId: string) {
    return Boolean(
      await (await potCol('potcasts_host_eligibilities')).findOne({ userId }),
    );
  }

  static async create(input: {
    applicantId: string;
    contestId: string;
    statement: string;
  }) {
    const id = randomUUID();
    await (
      await potCol('potcasts_audition_applications')
    ).insertOne({
      _id: id,
      applicantId: input.applicantId,
      contestId: input.contestId,
      statement: input.statement,
      status: PotcastsAuditionStatus.SUBMITTED,
      createdAt: new Date(),
    });
    await (
      await potCol('potcasts_audition_audits')
    ).insertOne({
      _id: randomUUID(),
      applicationId: id,
      actorUserId: input.applicantId,
      previousStatus: PotcastsAuditionStatus.SUBMITTED,
      newStatus: PotcastsAuditionStatus.SUBMITTED,
      action: 'SUBMIT',
      createdAt: new Date(),
    });
    return hydrate(id);
  }

  static async resubmit(input: {
    applicationId: string;
    actorUserId: string;
    statement: string;
    previousStatus: PotcastsAuditionStatus;
  }) {
    await (
      await potCol('potcasts_audition_applications')
    ).updateOne(
      { _id: input.applicationId },
      {
        $set: {
          statement: input.statement,
          status: PotcastsAuditionStatus.SUBMITTED,
          feedback: null,
        },
      },
    );
    await (
      await potCol('potcasts_audition_audits')
    ).insertOne({
      _id: randomUUID(),
      applicationId: input.applicationId,
      actorUserId: input.actorUserId,
      previousStatus: input.previousStatus,
      newStatus: PotcastsAuditionStatus.SUBMITTED,
      action: 'RESUBMIT',
      createdAt: new Date(),
    });
    return hydrate(input.applicationId);
  }

  static countMaterials(applicationId: string) {
    return potCol('potcasts_audition_materials').then((col) =>
      col.countDocuments({ applicationId }),
    );
  }

  static async createMaterial(input: {
    applicationId: string;
    objectKey: string;
    contentType: string;
  }) {
    const doc = { _id: randomUUID(), ...input, createdAt: new Date() };
    await (await potCol('potcasts_audition_materials')).insertOne(doc);
    return potId(doc);
  }

  static async findMaterialByKey(applicationId: string, objectKey: string) {
    const row = await (
      await potCol('potcasts_audition_materials')
    ).findOne({
      applicationId,
      objectKey,
    });
    return row ? potId(row) : null;
  }

  static async findMaterialById(id: string) {
    const row = await (await potCol('potcasts_audition_materials')).findOne({ _id: id });
    if (!row) return null;
    const application = await (
      await potCol('potcasts_audition_applications')
    ).findOne({
      _id: row.applicationId,
    });
    return {
      ...potId(row),
      application: application ? { applicantId: application.applicantId } : null,
    };
  }

  static async confirmMaterial(id: string, byteSize: number) {
    await (
      await potCol('potcasts_audition_materials')
    ).updateOne({ _id: id }, { $set: { byteSize, confirmedAt: new Date() } });
    return this.findMaterialById(id);
  }

  static async listForAdmin(status?: PotcastsAuditionStatus) {
    const rows = await (
      await potCol('potcasts_audition_applications')
    )
      .find(status ? { status } : {})
      .sort({ createdAt: -1 })
      .toArray();
    const hydrated = await Promise.all(rows.map((row) => hydrate(String(row._id))));
    return hydrated.filter((row) => row !== null);
  }

  static async applyReview(input: {
    applicationId: string;
    actorUserId: string;
    applicantId: string;
    previousStatus: PotcastsAuditionStatus;
    newStatus: PotcastsAuditionStatus;
    action: string;
    reason: string;
    grantEligibility: boolean;
  }) {
    await withMongoTransaction(async (session) => {
      await (
        await potCol('potcasts_audition_applications')
      ).updateOne(
        { _id: input.applicationId },
        { $set: { status: input.newStatus, feedback: input.reason } },
        { session },
      );
      await (
        await potCol('potcasts_audition_audits')
      ).insertOne(
        {
          _id: randomUUID(),
          applicationId: input.applicationId,
          actorUserId: input.actorUserId,
          previousStatus: input.previousStatus,
          newStatus: input.newStatus,
          action: input.action,
          reason: input.reason,
          createdAt: new Date(),
        },
        { session },
      );
      await (
        await potCol('potcasts_audition_notices')
      ).insertOne(
        {
          _id: randomUUID(),
          userId: input.applicantId,
          applicationId: input.applicationId,
          kind: input.action,
          message: input.reason,
          createdAt: new Date(),
        },
        { session },
      );
      if (input.grantEligibility) {
        const existing = await (
          await potCol('potcasts_host_eligibilities')
        ).findOne({ userId: input.applicantId }, { session });
        if (!existing) {
          await (
            await potCol('potcasts_host_eligibilities')
          ).insertOne(
            {
              _id: randomUUID(),
              userId: input.applicantId,
              applicationId: input.applicationId,
              grantedAt: new Date(),
            },
            { session },
          );
        }
      }
    });
    return hydrate(input.applicationId);
  }
}
