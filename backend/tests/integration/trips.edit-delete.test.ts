import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../../src/app.ts';
import { pool } from '../../src/config/db.ts';
import { buildUser, loginAs } from '../helpers/auth.ts';
import { createTrip } from '../helpers/trips.ts';

const tripPath = (tripId: string) => `/api/trips/${tripId}`;
const proposalsPath = (tripId: string) =>
  `${tripPath(tripId)}/proposals`;

const validProposal = {
  placeName: 'Louvre Museum',
  latitude: 48.8606,
  longitude: 2.3376,
  category: 'culture',
  day: '2026-12-01',
  startTime: '10:00',
  endTime: '12:00',
  note: 'Visit the permanent collection',
  votingDurationHours: 24,
};

async function addMemberToTrip(
  tripId: string,
  member: Awaited<ReturnType<typeof loginAs>>,
): Promise<void> {
  const memberId = (await member.get('/api/auth/me')).body.id;

  await pool.query(
    `INSERT INTO trip_members (trip_id, user_id, role)
     VALUES ($1, $2, 'member')`,
    [tripId, memberId],
  );
}

async function countRows(
  table: 'trips' | 'trip_members' | 'invitations' | 'proposals' | 'proposal_votes',
): Promise<number> {
  const { rows } = await pool.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM ${table}`,
  );

  return rows[0].total;
}

describe('PATCH /api/trips/:tripId and DELETE /api/trips/:tripId (US-13)', () => {
  it('updates trip fields partially when no proposals fall outside the new dates', async () => {
    const organizer = await loginAs();
    const trip = await createTrip(organizer);

    const response = await organizer
      .patch(tripPath(trip.id))
      .send({ name: 'Updated Paris', startDate: '2026-12-02' })
      .expect(200);

    expect(response.body).toMatchObject({
      id: trip.id,
      name: 'Updated Paris',
      destination: 'Paris, France',
      startDate: '2026-12-02',
      endDate: '2026-12-05',
      type: 'collaborative',
      role: 'organizer',
    });
  });

  it('rejects invalid fields, an empty patch, and attempts to change trip type', async () => {
    const organizer = await loginAs();
    const trip = await createTrip(organizer);

    const empty = await organizer.patch(tripPath(trip.id)).send({});
    expect(empty.status).toBe(400);

    const blankName = await organizer
      .patch(tripPath(trip.id))
      .send({ name: ' ' });
    expect(blankName.status).toBe(400);
    expect(blankName.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'name' })]),
    );

    const invalidRange = await organizer
      .patch(tripPath(trip.id))
      .send({ endDate: '2026-11-30' });
    expect(invalidRange.status).toBe(400);
    expect(invalidRange.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'endDate' })]),
    );

    const typeChange = await organizer
      .patch(tripPath(trip.id))
      .send({ type: 'solo' });
    expect(typeChange.status).toBe(400);
    expect(typeChange.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'type' })]),
    );

    await organizer
      .patch(tripPath(trip.id))
      .send({ name: 'Changed', unexpected: true })
      .expect(400);
    expect((await organizer.get('/api/trips')).body[0].name).toBe('Paris');
  });

  it('does not change dates before confirmation, then deletes out-of-range proposals and votes', async () => {
    const organizer = await loginAs();
    const member = await loginAs(
      buildUser({ name: 'Luis', email: 'luis@example.com' }),
    );
    const trip = await createTrip(organizer);
    await addMemberToTrip(trip.id, member);

    const outsideProposal = await organizer
      .post(proposalsPath(trip.id))
      .send(validProposal)
      .expect(201);
    await member
      .post(`${proposalsPath(trip.id)}/${outsideProposal.body.id}/vote`)
      .send({ value: 'for' })
      .expect(200);
    await pool.query('UPDATE proposals SET status = $2 WHERE id = $1', [
      outsideProposal.body.id,
      'approved',
    ]);

    await organizer
      .post(proposalsPath(trip.id))
      .send({
        ...validProposal,
        placeName: 'In-range activity',
        day: '2026-12-04',
      })
      .expect(201);

    const firstAttempt = await organizer
      .patch(tripPath(trip.id))
      .send({ startDate: '2026-12-02' });

    expect(firstAttempt.status).toBe(409);
    expect(firstAttempt.body.error.code).toBe('OUT_OF_RANGE_PROPOSALS');
    expect(firstAttempt.body.error.details).toEqual({ proposalCount: 1 });
    expect((await organizer.get('/api/trips')).body[0]).toMatchObject({
      startDate: '2026-12-01',
      endDate: '2026-12-05',
    });
    expect(await countRows('proposals')).toBe(2);
    expect(await countRows('proposal_votes')).toBe(1);

    const confirmed = await organizer
      .patch(tripPath(trip.id))
      .send({
        startDate: '2026-12-02',
        confirmOutOfRangeProposalDeletion: true,
        expectedOutOfRangeProposalCount: 1,
      })
      .expect(200);

    expect(confirmed.body.startDate).toBe('2026-12-02');
    expect(await countRows('proposals')).toBe(1);
    expect(await countRows('proposal_votes')).toBe(0);
  });

  it('asks for confirmation again if more proposals become out of range', async () => {
    const organizer = await loginAs();
    const trip = await createTrip(organizer);

    await organizer.post(proposalsPath(trip.id)).send(validProposal).expect(201);
    await organizer
      .patch(tripPath(trip.id))
      .send({ startDate: '2026-12-02' })
      .expect(409);

    await organizer
      .post(proposalsPath(trip.id))
      .send({ ...validProposal, placeName: 'Another out-of-range proposal' })
      .expect(201);

    const staleConfirmation = await organizer
      .patch(tripPath(trip.id))
      .send({
        startDate: '2026-12-02',
        confirmOutOfRangeProposalDeletion: true,
        expectedOutOfRangeProposalCount: 1,
      });

    expect(staleConfirmation.status).toBe(409);
    expect(staleConfirmation.body.error.details).toEqual({ proposalCount: 2 });
    expect((await organizer.get('/api/trips')).body[0].startDate).toBe(
      '2026-12-01',
    );
    expect(await countRows('proposals')).toBe(2);
  });

  it('requires authentication and organizer access, and returns 404 for missing trips', async () => {
    const organizer = await loginAs();
    const member = await loginAs(
      buildUser({ name: 'Luis', email: 'luis@example.com' }),
    );
    const nonMember = await loginAs(
      buildUser({ name: 'Marta', email: 'marta@example.com' }),
    );
    const trip = await createTrip(organizer);
    await addMemberToTrip(trip.id, member);

    await request(app).patch(tripPath(trip.id)).send({}).expect(401);
    await request(app).delete(tripPath(trip.id)).expect(401);

    await member
      .patch(tripPath(trip.id))
      .send({ name: 'Unauthorized edit' })
      .expect(403);
    await member.delete(tripPath(trip.id)).expect(403);
    await nonMember
      .patch(tripPath(trip.id))
      .send({ name: 'Unauthorized edit' })
      .expect(403);
    await nonMember.delete(tripPath(trip.id)).expect(403);
    expect(await countRows('trips')).toBe(1);

    const missingTripPath = tripPath(randomUUID());
    await organizer
      .patch(missingTripPath)
      .send({ name: 'Missing trip' })
      .expect(404);
    await organizer.delete(missingTripPath).expect(404);
  });

  it('deletes the trip and all dependent members, invitations, proposals, and votes', async () => {
    const organizer = await loginAs();
    const member = await loginAs(
      buildUser({ name: 'Luis', email: 'luis@example.com' }),
    );
    const trip = await createTrip(organizer);
    await addMemberToTrip(trip.id, member);

    await organizer.post(`${tripPath(trip.id)}/invitation`).expect(201);
    const proposal = await organizer
      .post(proposalsPath(trip.id))
      .send(validProposal)
      .expect(201);
    await member
      .post(`${proposalsPath(trip.id)}/${proposal.body.id}/vote`)
      .send({ value: 'against' })
      .expect(200);

    await organizer.delete(tripPath(trip.id)).expect(204);

    expect(await countRows('trips')).toBe(0);
    expect(await countRows('trip_members')).toBe(0);
    expect(await countRows('invitations')).toBe(0);
    expect(await countRows('proposals')).toBe(0);
    expect(await countRows('proposal_votes')).toBe(0);
  });
});
