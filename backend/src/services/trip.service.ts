import { pool } from '../config/db.ts';
import type { PoolClient } from 'pg';
import type { NewTrip, Trip, TripWithRole } from '../models/trip.model.ts';
import { AppError } from '../utils/AppError.ts';
import { isForeignKeyViolation } from '../utils/dbErrors.ts';
import type {
  CreateTripInput,
  UpdateTripInput,
} from '../validators/trip.validators.ts';

const DEFAULT_MAX_MEMBERS = 15;

interface TripForUpdate extends Trip {
  role: string | null;
}

interface ProposalCountRow {
  proposalCount: number;
}

interface TripUpdateValues {
  name: string;
  destination: string;
  startDate: string;
  endDate: string;
}

// Dates are read as text (YYYY-MM-DD) so the driver does not turn them into
// JavaScript dates, which would shift them with the server's time zone.
const TRIP_COLUMNS = `id, name, destination,
  start_date::text AS "startDate", end_date::text AS "endDate",
  type, max_members AS "maxMembers", created_at AS "createdAt"`;

export const tripModel = {
  async withTransaction<T>(
    operation: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await pool.connect();

    try {
      await client.query('BEGIN');
      const result = await operation(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  async createWithOrganizer(userId: string, trip: NewTrip): Promise<Trip> {
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      const { rows } = await client.query<Trip>(
        `INSERT INTO trips (name, destination, start_date, end_date, type, max_members)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING ${TRIP_COLUMNS}`,
        [
          trip.name,
          trip.destination,
          trip.startDate,
          trip.endDate,
          trip.type,
          trip.maxMembers,
        ],
      );

      await client.query(
        `INSERT INTO trip_members (trip_id, user_id, role)
         VALUES ($1, $2, 'organizer')`,
        [rows[0].id, userId],
      );

      await client.query('COMMIT');

      return rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  async listForUser(userId: string): Promise<TripWithRole[]> {
    const { rows } = await pool.query<TripWithRole>(
      `SELECT ${TRIP_COLUMNS}, m.role
         FROM trips t
         JOIN trip_members m ON m.trip_id = t.id
        WHERE m.user_id = $1
        ORDER BY t.start_date, t.created_at, t.id`,
      [userId],
    );

    return rows;
  },

  async findForUpdate(
    client: PoolClient,
    tripId: string,
    userId: string,
  ): Promise<TripForUpdate | undefined> {
    const { rows } = await client.query<TripForUpdate>(
      `SELECT ${TRIP_COLUMNS}, m.role
         FROM trips t
         LEFT JOIN trip_members m
           ON m.trip_id = t.id
          AND m.user_id = $2
        WHERE t.id = $1
        FOR UPDATE OF t`,
      [tripId, userId],
    );

    return rows[0];
  },

  async countOutOfRangeProposals(
    client: PoolClient,
    tripId: string,
    startDate: string,
    endDate: string,
  ): Promise<number> {
    const { rows } = await client.query<ProposalCountRow>(
      `SELECT count(*)::int AS "proposalCount"
         FROM proposals
        WHERE trip_id = $1
          AND (day < $2 OR day > $3)`,
      [tripId, startDate, endDate],
    );

    return rows[0].proposalCount;
  },

  async deleteOutOfRangeProposals(
    client: PoolClient,
    tripId: string,
    startDate: string,
    endDate: string,
  ): Promise<number> {
    const { rows } = await client.query<{ id: string }>(
      `DELETE FROM proposals
        WHERE trip_id = $1
          AND (day < $2 OR day > $3)
        RETURNING id`,
      [tripId, startDate, endDate],
    );

    return rows.length;
  },

  async update(
    client: PoolClient,
    tripId: string,
    trip: TripUpdateValues,
  ): Promise<Trip> {
    const { rows } = await client.query<Trip>(
      `UPDATE trips
          SET name = $2,
              destination = $3,
              start_date = $4,
              end_date = $5
        WHERE id = $1
        RETURNING ${TRIP_COLUMNS}`,
      [tripId, trip.name, trip.destination, trip.startDate, trip.endDate],
    );

    return rows[0];
  },

  async delete(client: PoolClient, tripId: string): Promise<void> {
    await client.query('DELETE FROM trips WHERE id = $1', [tripId]);
  },

  async deleteOpenProposalVotes(
    client: PoolClient,
    tripId: string,
    userId: string,
  ): Promise<void> {
    await client.query(
      `DELETE FROM proposal_votes AS votes
        USING proposals
        WHERE votes.proposal_id = proposals.id
          AND proposals.trip_id = $1
          AND proposals.status = 'open'
          AND votes.user_id = $2`,
      [tripId, userId],
    );
  },

  async deleteMembership(
    client: PoolClient,
    tripId: string,
    userId: string,
  ): Promise<void> {
    await client.query(
      `DELETE FROM trip_members
        WHERE trip_id = $1
          AND user_id = $2`,
      [tripId, userId],
    );
  },
};

interface TripServiceDependencies {
  tripModel: Pick<
    typeof tripModel,
    | 'createWithOrganizer'
    | 'listForUser'
    | 'withTransaction'
    | 'findForUpdate'
    | 'countOutOfRangeProposals'
    | 'deleteOutOfRangeProposals'
    | 'update'
    | 'delete'
    | 'deleteOpenProposalVotes'
    | 'deleteMembership'
  >;
}

function assertOrganizer(trip: TripForUpdate | undefined): asserts trip is TripForUpdate {
  if (!trip) {
    throw new AppError(404, 'NOT_FOUND', 'Trip not found');
  }

  if (trip.role !== 'organizer') {
    throw new AppError(403, 'FORBIDDEN', 'Only the trip organizer can manage it');
  }
}

function proposalConfirmationError(proposalCount: number): AppError {
  return new AppError(
    409,
    'OUT_OF_RANGE_PROPOSALS',
    `Changing these dates will delete ${proposalCount} proposal(s) outside the new trip range`,
    { proposalCount },
  );
}

export function createTripService({ tripModel }: TripServiceDependencies) {
  return {
    async createTrip(
      userId: string,
      input: CreateTripInput,
    ): Promise<TripWithRole> {
      const maxMembers = input.type === 'solo' ? 1 : DEFAULT_MAX_MEMBERS;

      try {
        const trip = await tripModel.createWithOrganizer(userId, {
          ...input,
          maxMembers,
        });

        return { ...trip, role: 'organizer' };
      } catch (error) {
        if (isForeignKeyViolation(error)) {
          throw new AppError(401, 'UNAUTHENTICATED', 'Log in required');
        }
        throw error;
      }
    },

    listTrips(userId: string): Promise<TripWithRole[]> {
      return tripModel.listForUser(userId);
    },

    async updateTrip(
      userId: string,
      tripId: string,
      input: UpdateTripInput,
    ): Promise<TripWithRole> {
      return tripModel.withTransaction(async (client) => {
        const currentTrip = await tripModel.findForUpdate(
          client,
          tripId,
          userId,
        );
        assertOrganizer(currentTrip);

        const updatedValues: TripUpdateValues = {
          name: input.name ?? currentTrip.name,
          destination: input.destination ?? currentTrip.destination,
          startDate: input.startDate ?? currentTrip.startDate,
          endDate: input.endDate ?? currentTrip.endDate,
        };

        if (updatedValues.endDate < updatedValues.startDate) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request data', [
            {
              field: 'endDate',
              message: 'End date must not be before start date',
            },
          ]);
        }

        const datesChanged =
          updatedValues.startDate !== currentTrip.startDate ||
          updatedValues.endDate !== currentTrip.endDate;

        if (datesChanged) {
          const proposalCount = await tripModel.countOutOfRangeProposals(
            client,
            tripId,
            updatedValues.startDate,
            updatedValues.endDate,
          );
          const confirmedCount = input.expectedOutOfRangeProposalCount;

          if (
            proposalCount > 0 &&
            (input.confirmOutOfRangeProposalDeletion !== true ||
              confirmedCount === undefined ||
              proposalCount > confirmedCount)
          ) {
            throw proposalConfirmationError(proposalCount);
          }

          if (proposalCount > 0) {
            await tripModel.deleteOutOfRangeProposals(
              client,
              tripId,
              updatedValues.startDate,
              updatedValues.endDate,
            );
          }
        }

        const updatedTrip = await tripModel.update(
          client,
          tripId,
          updatedValues,
        );

        return { ...updatedTrip, role: 'organizer' };
      });
    },

    async deleteTrip(userId: string, tripId: string): Promise<void> {
      await tripModel.withTransaction(async (client) => {
        const trip = await tripModel.findForUpdate(client, tripId, userId);
        assertOrganizer(trip);
        await tripModel.delete(client, tripId);
      });
    },

    async leaveTrip(userId: string, tripId: string): Promise<void> {
      await tripModel.withTransaction(async (client) => {
        const trip = await tripModel.findForUpdate(client, tripId, userId);

        if (!trip) {
          throw new AppError(404, 'NOT_FOUND', 'Trip not found');
        }

        if (!trip.role) {
          throw new AppError(403, 'FORBIDDEN', 'You are not a trip member');
        }

        if (trip.role === 'organizer') {
          throw new AppError(
            403,
            'FORBIDDEN',
            'The trip organizer cannot leave the trip',
          );
        }

        await tripModel.deleteOpenProposalVotes(client, tripId, userId);
        await tripModel.deleteMembership(client, tripId, userId);
      });
    },
  };
}

export type TripService = ReturnType<typeof createTripService>;
