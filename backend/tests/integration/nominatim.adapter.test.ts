import { describe, expect, it, vi } from 'vitest';
import { createNominatimAdapter } from '../../src/adapters/nominatim.adapter.ts';

describe('Nominatim adapter (US-08)', () => {
  it('sends an identifying User-Agent and maps place results', async () => {
    let requestUrl: URL | undefined;
    let requestAgent: string | null = null;
    const adapter = createNominatimAdapter({
      fetcher: async (input, init) => {
        requestUrl = new URL(input.toString());
        requestAgent = new Headers(init?.headers).get('User-Agent');
        return new Response(
          JSON.stringify([
            {
              name: 'Louvre Museum',
              display_name: 'Louvre Museum, Paris, France',
              lat: '48.8606',
              lon: '2.3376',
            },
          ]),
          { status: 200 },
        );
      },
      getUserAgent: () => 'MapMates/1.0 (contact@example.com)',
      now: () => 10_000,
    });

    await expect(adapter.searchPlaces('Louvre')).resolves.toEqual([
      {
        placeName: 'Louvre Museum',
        latitude: 48.8606,
        longitude: 2.3376,
      },
    ]);
    expect(requestUrl?.searchParams.get('q')).toBe('Louvre');
    expect(requestUrl?.searchParams.get('format')).toBe('jsonv2');
    expect(requestUrl?.searchParams.get('limit')).toBe('5');
    expect(requestAgent).toBe('MapMates/1.0 (contact@example.com)');
  });

  it('returns 429 when a second upstream request is attempted within one second [ST-24]', async () => {
    let currentTime = 20_000;
    let fetchCount = 0;
    const adapter = createNominatimAdapter({
      fetcher: async () => {
        fetchCount += 1;
        return new Response('[]', { status: 200 });
      },
      getUserAgent: () => 'MapMates/1.0 (contact@example.com)',
      now: () => currentTime,
    });

    await adapter.searchPlaces('Paris');
    await expect(adapter.searchPlaces('Tokyo')).rejects.toMatchObject({
      statusCode: 429,
      code: 'TOO_MANY_REQUESTS',
    });

    currentTime += 1000;
    await adapter.searchPlaces('Tokyo');
    expect(fetchCount).toBe(2);
  });

  it('maps upstream rate limiting to 429 and unavailability to 502 [ST-24, ST-25]', async () => {
    const rateLimited = createNominatimAdapter({
      fetcher: async () => new Response('', { status: 429 }),
      getUserAgent: () => 'MapMates/1.0 (contact@example.com)',
    });
    const unavailable = createNominatimAdapter({
      fetcher: async () => new Response('', { status: 503 }),
      getUserAgent: () => 'MapMates/1.0 (contact@example.com)',
    });
    const invalidResponse = createNominatimAdapter({
      fetcher: async () => new Response('invalid json', { status: 200 }),
      getUserAgent: () => 'MapMates/1.0 (contact@example.com)',
    });

    await expect(rateLimited.searchPlaces('Paris')).rejects.toMatchObject({
      statusCode: 429,
      code: 'TOO_MANY_REQUESTS',
    });
    await expect(unavailable.searchPlaces('Paris')).rejects.toMatchObject({
      statusCode: 502,
      code: 'GEOCODING_UNAVAILABLE',
    });
    await expect(invalidResponse.searchPlaces('Paris')).rejects.toMatchObject({
      statusCode: 502,
      code: 'GEOCODING_UNAVAILABLE',
    });
  });

  it('logs allowlisted upstream headers without logging request data [ST-25]', async () => {
    const logger = { error: vi.fn() };
    const query = 'private place search';
    const userAgent = 'MapMates/1.0 (private@example.com)';
    const responseBody = 'private upstream response body';
    const adapter = createNominatimAdapter({
      fetcher: async () =>
        new Response(responseBody, {
          status: 503,
          headers: {
            server: 'nominatim.example',
            via: 'proxy.example',
            'retry-after': '60',
            'content-type': 'text/plain',
            'cf-ray': 'request-ray',
            'x-request-id': 'request-id',
            'x-private-header': 'must-not-be-logged',
          },
        }),
      getUserAgent: () => userAgent,
      logger,
    });

    await expect(adapter.searchPlaces(query)).rejects.toMatchObject({
      statusCode: 502,
      code: 'GEOCODING_UNAVAILABLE',
    });

    expect(logger.error).toHaveBeenCalledWith(
      'Nominatim returned a non-success status',
      {
        status: 503,
        headers: {
          server: 'nominatim.example',
          via: 'proxy.example',
          'retry-after': '60',
          'content-type': 'text/plain',
          'cf-ray': 'request-ray',
          'x-request-id': 'request-id',
        },
      },
    );
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(query);
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(userAgent);
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(responseBody);
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(
      'must-not-be-logged',
    );
  });

  it('logs network failure type without logging the error message [ST-25]', async () => {
    const logger = { error: vi.fn() };
    const failure = Object.assign(new Error('private place search'), {
      name: 'TimeoutError',
    });
    const adapter = createNominatimAdapter({
      fetcher: async () => {
        throw failure;
      },
      getUserAgent: () => 'MapMates/1.0 (private@example.com)',
      logger,
    });

    await expect(adapter.searchPlaces('Paris')).rejects.toMatchObject({
      statusCode: 502,
      code: 'GEOCODING_UNAVAILABLE',
    });

    expect(logger.error).toHaveBeenCalledWith('Nominatim request failed', {
      errorName: 'TimeoutError',
    });
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(
      failure.message,
    );
  });

  it('returns 502 when no identifying User-Agent is configured', async () => {
    let fetchCalled = false;
    const adapter = createNominatimAdapter({
      fetcher: async () => {
        fetchCalled = true;
        return new Response('[]', { status: 200 });
      },
      getUserAgent: () => '',
    });

    await expect(adapter.searchPlaces('Paris')).rejects.toMatchObject({
      statusCode: 502,
      code: 'GEOCODING_UNAVAILABLE',
    });
    expect(fetchCalled).toBe(false);
  });
});
