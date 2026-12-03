import type { PoolClient } from 'pg';
import { pool } from '../config/db.ts';
import type {
  NewProposal,
  Proposal,
  ProposalVoteResult,
  ProposalVoteValue,
  ProposalStatus,
  ProposalWithVotes,
} from '../models/proposal.model.ts';
import { AppError } from '../utils/AppError.ts';
import type {
  CreateProposalInput,
  ProposalResolutionInput,
  ProposalVoteInput,
} from '../validators/proposal.validators.ts';

interface ProposalTripRow {
  id: string;
  type: 'solo' | 'collaborative';
  startDate: string;
  endDate: string;
}

interface ProposalAccessRow {
  role: string | null;
}

interface TripRoleRow {
  role: string | null;
}

interface OverlapRow {
  overlaps: boolean;
}

interface ProposalVotingRow {
  id: string;
  status: ProposalStatus;
  votingOpen: boolean;
  day: string;
  startTime: string;
  endTime: string;
}

interface ProposalRemovalRow {
  authorId: string;
  status: ProposalStatus;
  votingOpen: boolean;
}

interface VoteCountsRow {
  forVotes: number;
  againstVotes: number;
}

interface ExpiredProposalRow {
  id: string;
  day: string;
  startTime: string;
  endTime: string;
}

const PROPOSAL_COLUMNS = `id,
  trip_id AS "tripId",
  author_id AS "authorId",
  place_name AS "placeName",
  lat::double precision AS latitude,
  lon::double precision AS longitude,
  category,
  day::text AS day,
  to_char(start_time, 'HH24:MI') AS "startTime",
  to_char(end_time, 'HH24:MI') AS "endTime",
  note,
  voting_deadline AS "votingDeadline",
  status,
  created_at AS "createdAt"`;

export const proposalModel = {
  async findTripForUpdate(
    client: PoolClient,
    tripId: string,
  ): Promise<ProposalTripRow | undefined> {
    const { rows } = await client.query<ProposalTripRow>(
      `SELECT id,
              type,
              start_date::text AS "startDate",
              end_date::text AS "endDate"
         FROM trips
        WHERE id = $1
        FOR UPDATE`,
      [tripId],
    );

    return rows[0];
  },

  async findMemberRole(
    client: PoolClient,
    tripId: string,
    userId: string,
  ): Promise<ProposalAccessRow> {
    const { rows } = await client.query<ProposalAccessRow>(
      `SELECT role
         FROM trip_members
        WHERE trip_id = $1
          AND user_id = $2`,
      [tripId, userId],
    );

    return rows[0] ?? { role: null };
  },

  async findTripRole(
    client: PoolClient,
    tripId: string,
    userId: string,
  ): Promise<TripRoleRow | undefined> {
    const { rows } = await client.query<TripRoleRow>(
      `SELECT m.role
         FROM trips t
         LEFT JOIN trip_members m
           ON m.trip_id = t.id
          AND m.user_id = $2
        WHERE t.id = $1`,
      [tripId, userId],
    );

    return rows[0];
  },

  async hasApprovedOverlap(
    client: PoolClient,
    tripId: string,
    day: string,
    startTime: string,
    endTime: string,
  ): Promise<boolean> {
    const { rows } = await client.query<OverlapRow>(
      `SELECT EXISTS (
         SELECT 1
           FROM proposals
          WHERE trip_id = $1
            AND day = $2
            AND status = 'approved'
            AND start_time < $4
            AND end_time > $3
       ) AS overlaps`,
      [tripId, day, startTime, endTime],
    );

    return rows[0].overlaps;
  },

  async create(client: PoolClient, proposal: NewProposal): Promise<Proposal> {
    const { rows } = await client.query<Proposal>(
      `INSERT INTO proposals (
         trip_id,
         author_id,
         place_name,
         lat,
         lon,
         category,
         day,
         start_time,
         end_time,
         note,
         voting_deadline,
         status
       )
       VALUES (
         $1,
         $2,
         $3,
         $4,
         $5,
         $6,
         $7,
         $8,
         $9,
         $10,
         now() + ($11 * interval '1 hour'),
         $12
       )
       RETURNING ${PROPOSAL_COLUMNS}`,
      [
        proposal.tripId,
        proposal.authorId,
        proposal.placeName,
        proposal.latitude,
        proposal.longitude,
        proposal.category,
        proposal.day,
        proposal.startTime,
        proposal.endTime,
        proposal.note,
        proposal.votingDurationHours,
        proposal.status,
      ],
    );

    return rows[0];
  },

  async listApproved(client: PoolClient, tripId: string): Promise<Proposal[]> {
    const { rows } = await client.query<Proposal>(
      `SELECT ${PROPOSAL_COLUMNS}
         FROM proposals
        WHERE trip_id = $1
          AND status = 'approved'
        ORDER BY day, start_time, id`,
      [tripId],
    );

    return rows;
  },

  async listWithVotes(
    client: PoolClient,
    tripId: string,
    userId: string,
  ): Promise<ProposalWithVotes[]> {
    const { rows } = await client.query<ProposalWithVotes>(
      `SELECT id,
              place_name AS "placeName",
              category,
              day::text AS day,
              to_char(start_time, 'HH24:MI') AS "startTime",
              to_char(end_time, 'HH24:MI') AS "endTime",
              voting_deadline AS "votingDeadline",
              status,
              (SELECT count(*)::int
                 FROM proposal_votes
                WHERE proposal_id = proposals.id
                  AND value = 'for') AS "forVotes",
              (SELECT count(*)::int
                 FROM proposal_votes
                WHERE proposal_id = proposals.id
                  AND value = 'against') AS "againstVotes",
              (SELECT value
                 FROM proposal_votes
                WHERE proposal_id = proposals.id
                  AND user_id = $2) AS "userVote",
              (author_id = $2) AS "isAuthor"
         FROM proposals
        WHERE trip_id = $1
        ORDER BY created_at DESC, id`,
      [tripId, userId],
    );

    return rows;
  },

  async findExpiredOpenForUpdate(
    client: PoolClient,
    tripId: string,
  ): Promise<ExpiredProposalRow[]> {
    const { rows } = await client.query<ExpiredProposalRow>(
      `SELECT id,
              day::text AS day,
              to_char(start_time, 'HH24:MI') AS "startTime",
              to_char(end_time, 'HH24:MI') AS "endTime"
         FROM proposals
        WHERE trip_id = $1
          AND status = 'open'
          AND voting_deadline <= clock_timestamp()
        ORDER BY id
        FOR UPDATE`,
      [tripId],
    );

    return rows;
  },

  async updateStatus(
    client: PoolClient,
    proposalId: string,
    status: ProposalStatus,
  ): Promise<void> {
    await client.query(
      'UPDATE proposals SET status = $2 WHERE id = $1',
      [proposalId, status],
    );
  },

  async findForVoting(
    client: PoolClient,
    tripId: string,
    proposalId: string,
  ): Promise<ProposalVotingRow | undefined> {
    const { rows } = await client.query<ProposalVotingRow>(
      `SELECT id,
              status,
              day::text AS day,
              to_char(start_time, 'HH24:MI') AS "startTime",
              to_char(end_time, 'HH24:MI') AS "endTime",
              voting_deadline > clock_timestamp() AS "votingOpen"
         FROM proposals
        WHERE trip_id = $1
          AND id = $2
        FOR UPDATE`,
      [tripId, proposalId],
    );

    return rows[0];
  },

  async findForRemoval(
    client: PoolClient,
    tripId: string,
    proposalId: string,
  ): Promise<ProposalRemovalRow | undefined> {
    const { rows } = await client.query<ProposalRemovalRow>(
      `SELECT author_id AS "authorId",
              status,
              voting_deadline > clock_timestamp() AS "votingOpen"
         FROM proposals
        WHERE trip_id = $1
          AND id = $2
        FOR UPDATE`,
      [tripId, proposalId],
    );

    return rows[0];
  },

  async deleteProposal(
    client: PoolClient,
    tripId: string,
    proposalId: string,
  ): Promise<void> {
    await client.query(
      `DELETE FROM proposals
        WHERE trip_id = $1
          AND id = $2`,
      [tripId, proposalId],
    );
  },

  async findVote(
    client: PoolClient,
    proposalId: string,
    userId: string,
  ): Promise<ProposalVoteValue | undefined> {
    const { rows } = await client.query<{ value: ProposalVoteValue }>(
      `SELECT value
         FROM proposal_votes
        WHERE proposal_id = $1
          AND user_id = $2`,
      [proposalId, userId],
    );

    return rows[0]?.value;
  },

  async upsertVote(
    client: PoolClient,
    proposalId: string,
    userId: string,
    value: ProposalVoteValue,
  ): Promise<void> {
    await client.query(
      `INSERT INTO proposal_votes (proposal_id, user_id, value)
       VALUES ($1, $2, $3)
       ON CONFLICT (proposal_id, user_id)
       DO UPDATE SET value = EXCLUDED.value`,
      [proposalId, userId, value],
    );
  },

  async deleteVote(
    client: PoolClient,
    proposalId: string,
    userId: string,
  ): Promise<void> {
    await client.query(
      `DELETE FROM proposal_votes
        WHERE proposal_id = $1
          AND user_id = $2`,
      [proposalId, userId],
    );
  },

  async countVotes(
    client: PoolClient,
    proposalId: string,
  ): Promise<VoteCountsRow> {
    const { rows } = await client.query<VoteCountsRow>(
      `SELECT count(*) FILTER (WHERE value = 'for')::int AS "forVotes",
              count(*) FILTER (WHERE value = 'against')::int AS "againstVotes"
         FROM proposal_votes
        WHERE proposal_id = $1`,
      [proposalId],
    );

    return rows[0];
  },
};

async function closeExpiredProposals(
  client: PoolClient,
  tripId: string,
  model: typeof proposalModel,
): Promise<void> {
  await model.findTripForUpdate(client, tripId);
  const expiredProposals = await model.findExpiredOpenForUpdate(client, tripId);

  for (const proposal of expiredProposals) {
    const status = await getClosedStatus(client, tripId, proposal, model);
    await model.updateStatus(client, proposal.id, status);
  }
}

async function getClosedStatus(
  client: PoolClient,
  tripId: string,
  proposal: ExpiredProposalRow,
  model: typeof proposalModel,
): Promise<ProposalStatus> {
  const { forVotes, againstVotes } = await model.countVotes(
    client,
    proposal.id,
  );

  if (forVotes > againstVotes) {
    const overlaps = await model.hasApprovedOverlap(
      client,
      tripId,
      proposal.day,
      proposal.startTime,
      proposal.endTime,
    );
    return overlaps ? 'rejected_conflict' : 'approved';
  }

  return forVotes < againstVotes ? 'rejected' : 'tied';
}

async function withOrganizerTrip<T>(
  userId: string,
  tripId: string,
  model: typeof proposalModel,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const trip = await model.findTripForUpdate(client, tripId);
    if (!trip) {
      throw new AppError(404, 'NOT_FOUND', 'Trip not found');
    }

    const membership = await model.findMemberRole(client, tripId, userId);
    if (membership.role !== 'organizer') {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only the trip organizer can manage voting',
      );
    }

    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

interface ProposalServiceDependencies {
  proposalModel: typeof proposalModel;
}

export function createProposalService({
  proposalModel,
}: ProposalServiceDependencies) {
  return {
    async listAll(
      userId: string,
      tripId: string,
    ): Promise<ProposalWithVotes[]> {
      const client = await pool.connect();

      try {
        await client.query('BEGIN');

        const trip = await proposalModel.findTripRole(client, tripId, userId);
        if (!trip) {
          throw new AppError(404, 'NOT_FOUND', 'Trip not found');
        }
        if (!trip.role) {
          throw new AppError(
            403,
            'FORBIDDEN',
            'You must be a trip member to view its proposals',
          );
        }

        await closeExpiredProposals(client, tripId, proposalModel);
        const proposals = await proposalModel.listWithVotes(
          client,
          tripId,
          userId,
        );
        await client.query('COMMIT');

        return proposals;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },

    async listApproved(userId: string, tripId: string): Promise<Proposal[]> {
      const client = await pool.connect();

      try {
        const trip = await proposalModel.findTripRole(client, tripId, userId);
        if (!trip) {
          throw new AppError(404, 'NOT_FOUND', 'Trip not found');
        }
        if (!trip.role) {
          throw new AppError(
            403,
            'FORBIDDEN',
            'You must be a trip member to view its itinerary',
          );
        }

        return proposalModel.listApproved(client, tripId);
      } finally {
        client.release();
      }
    },

    async create(
      userId: string,
      tripId: string,
      input: CreateProposalInput,
    ): Promise<Proposal> {
      const client = await pool.connect();

      try {
        await client.query('BEGIN');

        const trip = await proposalModel.findTripForUpdate(client, tripId);
        if (!trip) {
          throw new AppError(404, 'NOT_FOUND', 'Trip not found');
        }

        const membership = await proposalModel.findMemberRole(
          client,
          tripId,
          userId,
        );
        if (!membership.role) {
          throw new AppError(
            403,
            'FORBIDDEN',
            'You must be a trip member to create a proposal',
          );
        }

        if (input.day < trip.startDate || input.day > trip.endDate) {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            'Proposal day must fall within the trip dates',
            [{ field: 'day', message: 'Choose a day within the trip dates' }],
          );
        }

        const overlaps = await proposalModel.hasApprovedOverlap(
          client,
          tripId,
          input.day,
          input.startTime,
          input.endTime,
        );
        if (overlaps) {
          throw new AppError(
            409,
            'ACTIVITY_TIME_CONFLICT',
            'The proposed time overlaps an approved activity',
          );
        }

        const status: Extract<ProposalStatus, 'open' | 'approved'> =
          trip.type === 'solo' ? 'approved' : 'open';
        const proposal = await proposalModel.create(client, {
          ...input,
          tripId,
          authorId: userId,
          note: input.note || null,
          status,
        });

        await client.query('COMMIT');
        return proposal;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },

    async vote(
      userId: string,
      tripId: string,
      proposalId: string,
      input: ProposalVoteInput,
    ): Promise<ProposalVoteResult> {
      const client = await pool.connect();

      try {
        await client.query('BEGIN');

        await proposalModel.findTripForUpdate(client, tripId);
        const proposal = await proposalModel.findForVoting(
          client,
          tripId,
          proposalId,
        );
        if (!proposal) {
          throw new AppError(404, 'NOT_FOUND', 'Proposal not found');
        }

        const membership = await proposalModel.findMemberRole(
          client,
          tripId,
          userId,
        );
        if (!membership.role) {
          throw new AppError(
            403,
            'FORBIDDEN',
            'You must be a trip member to vote on its proposals',
          );
        }

        if (proposal.status !== 'open') {
          throw new AppError(
            409,
            'VOTING_CLOSED',
            'Voting is closed for this proposal',
          );
        }

        if (!proposal.votingOpen) {
          const status = await getClosedStatus(
            client,
            tripId,
            proposal,
            proposalModel,
          );
          await proposalModel.updateStatus(client, proposalId, status);
        } else {
          const currentVote = await proposalModel.findVote(
            client,
            proposalId,
            userId,
          );
          let userVote: ProposalVoteValue | null = input.value;
          if (currentVote === input.value) {
            await proposalModel.deleteVote(client, proposalId, userId);
            userVote = null;
          } else {
            await proposalModel.upsertVote(
              client,
              proposalId,
              userId,
              userVote,
            );
          }

          const counts = await proposalModel.countVotes(client, proposalId);
          await client.query('COMMIT');

          return { proposalId, ...counts, userVote };
        }

        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      throw new AppError(
        409,
        'VOTING_CLOSED',
        'Voting is closed for this proposal',
      );
    },

    async remove(
      userId: string,
      tripId: string,
      proposalId: string,
    ): Promise<void> {
      const client = await pool.connect();
      let expiredAuthorProposal = false;

      try {
        await client.query('BEGIN');

        const trip = await proposalModel.findTripForUpdate(client, tripId);
        if (!trip) {
          throw new AppError(404, 'NOT_FOUND', 'Trip not found');
        }

        const membership = await proposalModel.findMemberRole(
          client,
          tripId,
          userId,
        );
        if (!membership.role) {
          throw new AppError(
            403,
            'FORBIDDEN',
            'You must be a trip member to remove its proposals',
          );
        }

        const proposal = await proposalModel.findForRemoval(
          client,
          tripId,
          proposalId,
        );
        if (!proposal) {
          throw new AppError(404, 'NOT_FOUND', 'Proposal not found');
        }

        if (
          membership.role !== 'organizer' &&
          proposal.authorId !== userId
        ) {
          throw new AppError(
            403,
            'FORBIDDEN',
            'Only the proposal author or trip organizer can remove it',
          );
        }

        const isOrganizer = membership.role === 'organizer';
        if (!isOrganizer && proposal.status !== 'open') {
          throw new AppError(
            409,
            'PROPOSAL_NOT_OPEN',
            'Authors can only remove open proposals',
          );
        }

        if (!isOrganizer && !proposal.votingOpen) {
          await closeExpiredProposals(client, tripId, proposalModel);
          await client.query('COMMIT');
          expiredAuthorProposal = true;
        } else {
          await proposalModel.deleteProposal(client, tripId, proposalId);
          await client.query('COMMIT');
        }
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      if (expiredAuthorProposal) {
        throw new AppError(
          409,
          'PROPOSAL_NOT_OPEN',
          'Authors can only remove open proposals',
        );
      }
    },

    async closeVoting(
      userId: string,
      tripId: string,
      proposalId: string,
    ): Promise<{ proposalId: string; status: ProposalStatus }> {
      return withOrganizerTrip(
        userId,
        tripId,
        proposalModel,
        async (client) => {
          const proposal = await proposalModel.findForVoting(
            client,
            tripId,
            proposalId,
          );
          if (!proposal) {
            throw new AppError(404, 'NOT_FOUND', 'Proposal not found');
          }
          if (proposal.status !== 'open') {
            throw new AppError(
              409,
              'VOTING_CLOSED',
              'Voting is closed for this proposal',
            );
          }

          const status = await getClosedStatus(
            client,
            tripId,
            proposal,
            proposalModel,
          );
          await proposalModel.updateStatus(client, proposalId, status);
          return { proposalId, status };
        },
      );
    },

    async resolveTie(
      userId: string,
      tripId: string,
      proposalId: string,
      input: ProposalResolutionInput,
    ): Promise<{ proposalId: string; status: ProposalStatus }> {
      const result = await withOrganizerTrip(
        userId,
        tripId,
        proposalModel,
        async (client) => {
          const proposal = await proposalModel.findForVoting(
            client,
            tripId,
            proposalId,
          );
          if (!proposal) {
            throw new AppError(404, 'NOT_FOUND', 'Proposal not found');
          }

          let currentStatus = proposal.status;
          if (currentStatus === 'open') {
            if (proposal.votingOpen) {
              throw new AppError(
                409,
                'PROPOSAL_NOT_TIED',
                'Only tied proposals can be resolved',
              );
            }

            currentStatus = await getClosedStatus(
              client,
              tripId,
              proposal,
              proposalModel,
            );
            await proposalModel.updateStatus(client, proposalId, currentStatus);
          }

          if (currentStatus !== 'tied') {
            return { proposalId, status: currentStatus, resolved: false };
          }

          let status: ProposalStatus = 'rejected';
          if (input.decision === 'approve') {
            const overlaps = await proposalModel.hasApprovedOverlap(
              client,
              tripId,
              proposal.day,
              proposal.startTime,
              proposal.endTime,
            );
            status = overlaps ? 'rejected_conflict' : 'approved';
          }

          await proposalModel.updateStatus(client, proposalId, status);
          return { proposalId, status, resolved: true };
        },
      );

      if (!result.resolved) {
        throw new AppError(
          409,
          'PROPOSAL_NOT_TIED',
          'Only tied proposals can be resolved',
        );
      }

      return { proposalId, status: result.status };
    },
  };
}

export type ProposalService = ReturnType<typeof createProposalService>;
