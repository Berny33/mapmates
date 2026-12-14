import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../../src/app.ts';
import { pool } from '../../src/config/db.ts';
import { buildUser, loginAs } from '../helpers/auth.ts';
import { createTrip } from '../helpers/trips.ts';

const leavePath = (tripId: string) =>
  `/api/trips/${tripId}/membership`;
const proposalPath = (tripId: string) => `/api/trips/${tripId}/proposals`;
const proposalVotePath = (tripId: string, proposalId: string) =>
  `${proposalPath(tripId)}/${proposalId}/vote`;

const validProposal = {
  placeName: 'Louvre Museum',
  latitude: 48.8606,
  longitude: 2.3376,
  category: 'culture',
  day: '2026-12-02',
  startTime: '10:00',
  endTime: '12:00',
  note: 'Visit the permanent collection',
  votingDurationHours: 24,
};

async function addMemberToTrip(
  member: Awaited<ReturnType<typeof loginAs>>,
  tripId: string,
): Promise<string> {
  const { body } = await member.get('/api/auth/me').expect(200);
  await pool.query(
    `INSERT INTO trip_members (trip_id, user_id, role)
     VALUES ($1, $2, 'member')`,
    [tripId, body.id],
  );
  return body.id;
}

describe('DELETE /api/trips/:tripId/membership (US-07)', () => {
  it('removes membership and open-proposal votes while preserving proposals and closed votes', async () => {
    const organizer = await loginAs();
    const member = await loginAs(
      buildUser({ name: 'Luis', email: 'luis@example.com' }),
    );
    const trip = await createTrip(organizer);
    const memberId = await addMemberToTrip(member, trip.id);

    const openProposal = await member
      .post(proposalPath(trip.id))
      .send(validProposal)
      .expect(201);
    const closedProposal = await member
      .post(proposalPath(trip.id))
      .send({ ...validProposal, placeName: 'Orsay Museum' })
      .expect(201);

    await member
      .post(proposalVotePath(trip.id, openProposal.body.id))
      .send({ value: 'for' })
      .expect(200);
    await member
      .post(proposalVotePath(trip.id, closedProposal.body.id))
      .send({ value: 'against' })
      .expect(200);
    await pool.query("UPDATE proposals SET status = 'rejected' WHERE id = $1", [
      closedProposal.body.id,
    ]);

    await member.delete(leavePath(trip.id)).expect(204);

    const { rows: proposals } = await pool.query<{
      id: string;
      authorId: string;
    }>(
      `SELECT id, author_id AS "authorId"
         FROM proposals
        WHERE trip_id = $1`,
      [trip.id],
    );
    expect(proposals).toHaveLength(2);
    expect(proposals.every((proposal) => proposal.authorId === memberId)).toBe(
      true,
    );

    const { rows: votes } = await pool.query<{
      proposalId: string;
      userId: string;
    }>(
      `SELECT proposal_id AS "proposalId", user_id AS "userId"
         FROM proposal_votes
        WHERE proposal_id = ANY($1::uuid[])`,
      [[openProposal.body.id, closedProposal.body.id]],
    );
    expect(votes).toEqual([
      { proposalId: closedProposal.body.id, userId: memberId },
    ]);

    await member.get('/api/trips').expect(200, []);
    await member.get(proposalPath(trip.id)).expect(403);
  });

  it('rejects organizers, non-members, unauthenticated users, and invalid or missing trips [ST-03, ST-04, ST-09]', async () => {
    const organizer = await loginAs();
    const outsider = await loginAs(
      buildUser({ name: 'Luis', email: 'luis@example.com' }),
    );
    const trip = await createTrip(organizer);
    const member = await loginAs(
      buildUser({ name: 'Sofia', email: 'sofia@example.com' }),
    );
    await addMemberToTrip(member, trip.id);

    await organizer.delete(leavePath(trip.id)).expect(403);
    await outsider.delete(leavePath(trip.id)).expect(403);
    await outsider.delete(leavePath('not-a-uuid')).expect(400);
    await member.delete(leavePath(randomUUID())).expect(404);
    await request(app).delete(leavePath(trip.id)).expect(401);
  });
});
