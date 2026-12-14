import type { Proposal } from '../models/proposal.model.ts';

function escapeText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function foldLine(line: string): string {
  const folded: string[] = [];
  let segment = '';
  let segmentBytes = 0;

  for (const character of line) {
    const characterBytes = Buffer.byteLength(character, 'utf8');

    if (segmentBytes + characterBytes > 75) {
      folded.push(segment);
      segment = ' ';
      segmentBytes = 1;
    }

    segment += character;
    segmentBytes += characterBytes;
  }

  folded.push(segment);
  return folded.join('\r\n');
}

function formatLocalDateTime(day: string, time: string): string {
  // Proposal times have no stored timezone, so preserve them as floating local times.
  return `${day.replace(/-/g, '')}T${time.replace(':', '')}00`;
}

function formatTimestamp(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
}

export function serializeItineraryToIcs(
  proposals: readonly Proposal[],
): string {
  const timestamp = formatTimestamp(new Date());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MapMates//Itinerary//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  for (const proposal of proposals) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${proposal.id}@mapmates`,
      `DTSTAMP:${timestamp}`,
      `DTSTART:${formatLocalDateTime(proposal.day, proposal.startTime)}`,
      `DTEND:${formatLocalDateTime(proposal.day, proposal.endTime)}`,
      `SUMMARY:${escapeText(proposal.placeName)}`,
      `LOCATION:${escapeText(proposal.placeName)}`,
    );

    if (proposal.note) {
      lines.push(`DESCRIPTION:${escapeText(proposal.note)}`);
    }

    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}
