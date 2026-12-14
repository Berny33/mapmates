import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../../src/app.ts';
import { pool } from '../../src/config/db.ts';
import { buildUser, loginAs } from '../helpers/auth.ts';
import { createTrip } from '../helpers/trips.ts';

const proposalPath = (tripId: string) => `/api/trips/${tripId}/proposals`;
const deleteProposalPath = (tripId: string, proposalId: string) =>
  `${proposalPath(tripId)}/${proposalId}`;
const proposalVotePath = (tripId: string, proposalId: string) =>
  `${deleteProposalPath(tripId, proposalId)}/vote`;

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
): Promise<void> {
  const { body } = await member.get('/api/auth/me').expect(200);
  await pool.query(
    `INSERT INTO trip_members (trip_id, user_id, role)
     VALUES ($1, $2, 'member')`,
    [tripId, body.id],
  );
}

describe('DELETE /api/trips/:tripId/proposals/:proposalId (US-14)', () => {
  it('lets the author remove an open proposal and cascades its votes [BR-12]', async () => {
    const organizer = await loginAs(
      buildUser({ name: 'Organizer', email: 'organizer@example.com' }),
    );
    const author = await loginAs(
      buildUser({ name: 'Author', email: 'author@example.com' }),
    );
    const trip = await createTrip(organizer);
    await addMemberToTrip(author, trip.id);

    const proposal = await author
      .post(proposalPath(trip.id))
      .send(validProposal)
      .expect(201);
    await organizer
      .post(proposalVotePath(trip.id, proposal.body.id))
      .send({ value: 'for' })
      .expect(200);

    const authorFeed = await author.get(proposalPath(trip.id)).expect(200);
    const organizerFeed = await organizer.get(proposalPath(trip.id)).expect(200);
    expect(
      authorFeed.body.find(
        (item: { id: string }) => item.id === proposal.body.id,
      ).isAuthor,
    ).toBe(true);
    expect(
      organizerFeed.body.find(
        (item: { id: string }) => item.id === proposal.body.id,
      ).isAuthor,
    ).toBe(false);

    await author
      .delete(deleteProposalPath(trip.id, proposal.body.id))
      .expect(204);

    const { rows: proposals } = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM proposals WHERE id = $1',
      [proposal.body.id],
    );
    const { rows: votes } = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM proposal_votes WHERE proposal_id = $1',
      [proposal.body.id],
    );
    expect(proposals[0].count).toBe(0);
    expect(votes[0].count).toBe(0);
  });

  it('rejects author deletion after closure but lets the organizer remove an approved proposal [BR-05, BR-12]', async () => {
    const organizer = await loginAs(
      buildUser({ name: 'Organizer', email: 'organizer@example.com' }),
    );
    const author = await loginAs(
      buildUser({ name: 'Author', email: 'author@example.com' }),
    );
    const trip = await createTrip(organizer);
    await addMemberToTrip(author, trip.id);

    const proposal = await author
      .post(proposalPath(trip.id))
      .send(validProposal)
      .expect(201);
    await organizer
      .post(proposalVotePath(trip.id, proposal.body.id))
      .send({ value: 'for' })
      .expect(200);
    await pool.query(
      `UPDATE proposals
          SET voting_deadline = now() - interval '1 minute'
        WHERE id = $1`,
      [proposal.body.id],
    );

    const authorResponse = await author
      .delete(deleteProposalPath(trip.id, proposal.body.id))
      .expect(409);
    expect(authorResponse.body.error.code).toBe('PROPOSAL_NOT_OPEN');

    const { rows: statuses } = await pool.query<{ status: string }>(
      'SELECT status FROM proposals WHERE id = $1',
      [proposal.body.id],
    );
    expect(statuses[0].status).toBe('approved');

    const beforeDelete = await organizer
      .get(`/api/trips/${trip.id}/itinerary`)
      .expect(200);
    expect(beforeDelete.body).toContainEqual(
      expect.objectContaining({ id: proposal.body.id }),
    );

    await organizer
      .delete(deleteProposalPath(trip.id, proposal.body.id))
      .expect(204);

    const afterDelete = await organizer
      .get(`/api/trips/${trip.id}/itinerary`)
      .expect(200);
    expect(afterDelete.body).not.toContainEqual(
      expect.objectContaining({ id: proposal.body.id }),
    );

    const { rows: votes } = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM proposal_votes WHERE proposal_id = $1',
      [proposal.body.id],
    );
    expect(votes[0].count).toBe(0);
  });

  it('enforces author, membership, authentication, and identifier checks [ST-03, ST-04, ST-07, ST-09]', async () => {
    const organizer = await loginAs(
      buildUser({ name: 'Organizer', email: 'organizer@example.com' }),
    );
    const author = await loginAs(
      buildUser({ name: 'Author', email: 'author@example.com' }),
    );
    const otherMember = await loginAs(
      buildUser({ name: 'Member', email: 'member@example.com' }),
    );
    const outsider = await loginAs(
      buildUser({ name: 'Outsider', email: 'outsider@example.com' }),
    );
    const trip = await createTrip(organizer);
    await addMemberToTrip(author, trip.id);
    await addMemberToTrip(otherMember, trip.id);

    const proposal = await author
      .post(proposalPath(trip.id))
      .send(validProposal)
      .expect(201);

    await otherMember
      .delete(deleteProposalPath(trip.id, proposal.body.id))
      .expect(403);
    await outsider
      .delete(deleteProposalPath(trip.id, proposal.body.id))
      .expect(403);
    await author
      .delete(deleteProposalPath(trip.id, randomUUID()))
      .expect(404);
    await author
      .delete(deleteProposalPath(randomUUID(), proposal.body.id))
      .expect(404);
    await author
      .delete(deleteProposalPath(trip.id, 'not-a-uuid'))
      .expect(400);
    await request(app)
      .delete(deleteProposalPath(trip.id, proposal.body.id))
      .expect(401);
  });
});
