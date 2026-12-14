import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../../src/app.ts';
import { pool } from '../../src/config/db.ts';
import { buildUser, loginAs } from '../helpers/auth.ts';
import { createTrip } from '../helpers/trips.ts';

const proposalPath = (tripId: string) => `/api/trips/${tripId}/proposals`;
const itineraryPath = (tripId: string) => `/api/trips/${tripId}/itinerary.ics`;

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

function unfoldCalendar(calendar: string): string {
  return calendar.replace(/\r\n[ \t]/g, '');
}

describe('itinerary calendar export (US-15)', () => {
  it('downloads a calendar containing only approved activities [BR-05]', async () => {
    const member = await loginAs();
    const trip = await createTrip(member);
    const approvedProposal = await member
      .post(proposalPath(trip.id))
      .send(validProposal)
      .expect(201);
    const openProposal = await member
      .post(proposalPath(trip.id))
      .send({
        ...validProposal,
        placeName: 'Open proposal',
        startTime: '13:00',
        endTime: '14:00',
      })
      .expect(201);

    await pool.query("UPDATE proposals SET status = 'approved' WHERE id = $1", [
      approvedProposal.body.id,
    ]);

    const response = await member
      .get(itineraryPath(trip.id))
      .expect(200)
      .expect('Content-Type', /text\/calendar/)
      .expect(
        'Content-Disposition',
        'attachment; filename="trip-itinerary.ics"',
      );

    expect(response.text).toContain('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n');
    expect(response.text).toContain('END:VCALENDAR\r\n');
    expect(response.text.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(response.text).toContain(`UID:${approvedProposal.body.id}@mapmates`);
    expect(response.text).toContain('DTSTART:20261202T100000');
    expect(response.text).toContain('DTEND:20261202T120000');
    expect(response.text).toContain('SUMMARY:Louvre Museum');
    expect(response.text).toContain('LOCATION:Louvre Museum');
    expect(response.text).toContain(
      'DESCRIPTION:Visit the permanent collection',
    );
    expect(response.text).not.toContain(openProposal.body.placeName);
  });

  it('returns a valid calendar with no events for an empty itinerary', async () => {
    const member = await loginAs();
    const trip = await createTrip(member);

    const response = await member.get(itineraryPath(trip.id)).expect(200);

    expect(response.text).toContain('BEGIN:VCALENDAR');
    expect(response.text).toContain('END:VCALENDAR');
    expect(response.text).not.toContain('BEGIN:VEVENT');
  });

  it('omits the description when an activity has no note', async () => {
    const member = await loginAs();
    const trip = await createTrip(member, { type: 'solo' });

    await member
      .post(proposalPath(trip.id))
      .send({ ...validProposal, note: '' })
      .expect(201);

    const response = await member.get(itineraryPath(trip.id)).expect(200);

    expect(response.text).toContain('BEGIN:VEVENT');
    expect(response.text).not.toContain('DESCRIPTION:');
  });

  it('escapes text and folds long UTF-8 lines [ST-13]', async () => {
    const member = await loginAs();
    const trip = await createTrip(member, { type: 'solo' });
    const placeName = `Cafe, Central; O\\Connor ${'é'.repeat(80)}`;
    const note =
      'First line\r\nATTENDEE:attacker@example.com, slash\\ and semicolon;';

    await member
      .post(proposalPath(trip.id))
      .send({ ...validProposal, placeName, note })
      .expect(201);

    const response = await member.get(itineraryPath(trip.id)).expect(200);
    const unfolded = unfoldCalendar(response.text);

    expect(unfolded).toContain(
      `SUMMARY:Cafe\\, Central\\; O\\\\Connor ${'é'.repeat(80)}`,
    );
    expect(unfolded).toContain(
      String.raw`DESCRIPTION:First line\nATTENDEE:attacker@example.com\, slash\\ and semicolon\;`,
    );
    expect(
      response.text
        .split('\r\n')
        .every((line) => Buffer.byteLength(line, 'utf8') <= 75),
    ).toBe(true);
    expect(response.text.split('\r\n')).not.toContain(
      'ATTENDEE:attacker@example.com, slash\\ and semicolon;',
    );
  });

  it('requires authentication and trip membership [ST-03, ST-04]', async () => {
    const organizer = await loginAs();
    const nonMember = await loginAs(
      buildUser({ name: 'Other user', email: 'other@example.com' }),
    );
    const trip = await createTrip(organizer);

    await request(app).get(itineraryPath(trip.id)).expect(401);
    await nonMember.get(itineraryPath(trip.id)).expect(403);
    await organizer.get(itineraryPath(randomUUID())).expect(404);
    await organizer.get(itineraryPath('not-a-uuid')).expect(400);
  });
});
