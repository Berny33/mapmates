import { describe, expect, it, vi } from 'vitest';
import { createGeoapifyAdapter } from '../../src/adapters/geoapify.adapter.ts';

describe('Geoapify adapter (US-08)', () => {
  it('sends a server-side API key and maps place results', async () => {
    let requestUrl: URL | undefined;
    const apiKey = 'test-geoapify-key';
    const adapter = createGeoapifyAdapter({
      fetcher: async (input) => {
        requestUrl = new URL(input.toString());
        return new Response(
          JSON.stringify({
            results: [
              {
                name: 'Louvre Museum',
                formatted: 'Louvre Museum, Paris, France',
                lat: 48.8606,
                lon: 2.3376,
              },
              {
                name: 'Invalid location',
                formatted: 'Invalid location',
                lat: 100,
                lon: 200,
              },
            ],
          }),
          { status: 200 },
        );
      },
      getApiKey: () => apiKey,
      now: () => 10_000,
    });

    await expect(adapter.searchPlaces('Louvre')).resolves.toEqual([
      {
        placeName: 'Louvre Museum',
        latitude: 48.8606,
        longitude: 2.3376,
      },
    ]);
    expect(requestUrl?.origin).toBe('https://api.geoapify.com');
    expect(requestUrl?.pathname).toBe('/v1/geocode/search');
    expect(requestUrl?.searchParams.get('text')).toBe('Louvre');
    expect(requestUrl?.searchParams.get('format')).toBe('json');
    expect(requestUrl?.searchParams.get('limit')).toBe('5');
    expect(requestUrl?.searchParams.get('apiKey')).toBe(apiKey);
  });

  it('uses the formatted address when the result has no name', async () => {
    const adapter = createGeoapifyAdapter({
      fetcher: async () =>
        new Response(
          JSON.stringify({
            results: [
              {
                formatted: 'Paris, France',
                lat: 48.8566,
                lon: 2.3522,
              },
            ],
          }),
          { status: 200 },
        ),
      getApiKey: () => 'test-geoapify-key',
    });

    await expect(adapter.searchPlaces('Paris')).resolves.toEqual([
      {
        placeName: 'Paris, France',
        latitude: 48.8566,
        longitude: 2.3522,
      },
    ]);
  });

  it('returns 429 when a second upstream request is attempted within one second', async () => {
    let currentTime = 20_000;
    let fetchCount = 0;
    const adapter = createGeoapifyAdapter({
      fetcher: async () => {
        fetchCount += 1;
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      },
      getApiKey: () => 'test-geoapify-key',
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

  it('maps upstream rate limiting and service errors without exposing provider details', async () => {
    const logger = { error: vi.fn() };
    const apiKey = 'private-geoapify-key';
    const query = 'private search';
    const responseBody = 'private provider error';
    const rateLimited = createGeoapifyAdapter({
      fetcher: async () => new Response('', { status: 429 }),
      getApiKey: () => apiKey,
      logger,
    });
    const unavailable = createGeoapifyAdapter({
      fetcher: async () =>
        new Response(responseBody, {
          status: 503,
        }),
      getApiKey: () => apiKey,
      logger,
    });

    await expect(rateLimited.searchPlaces(query)).rejects.toMatchObject({
      statusCode: 429,
      code: 'TOO_MANY_REQUESTS',
    });
    await expect(unavailable.searchPlaces(query)).rejects.toMatchObject({
      statusCode: 502,
      code: 'GEOCODING_UNAVAILABLE',
    });

    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(query);
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(apiKey);
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(responseBody);
  });

  it('maps network failures without logging the error message or API key', async () => {
    const logger = { error: vi.fn() };
    const apiKey = 'private-geoapify-key';
    const query = 'private search';
    const failure = new Error('request failed with private data');
    const adapter = createGeoapifyAdapter({
      fetcher: async () => {
        throw failure;
      },
      getApiKey: () => apiKey,
      logger,
    });

    await expect(adapter.searchPlaces(query)).rejects.toMatchObject({
      statusCode: 502,
      code: 'GEOCODING_UNAVAILABLE',
    });

    expect(logger.error).toHaveBeenCalledWith('Geoapify request failed', {
      errorName: 'Error',
    });
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(query);
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(apiKey);
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(
      failure.message,
    );
  });

  it('returns 502 for invalid JSON and provider payloads', async () => {
    const invalidJson = createGeoapifyAdapter({
      fetcher: async () => new Response('invalid json', { status: 200 }),
      getApiKey: () => 'test-geoapify-key',
    });
    const invalidPayload = createGeoapifyAdapter({
      fetcher: async () =>
        new Response(
          JSON.stringify({
            results: [{ formatted: 'Invalid coordinates', lat: '1', lon: '2' }],
          }),
          { status: 200 },
        ),
      getApiKey: () => 'test-geoapify-key',
    });

    await expect(invalidJson.searchPlaces('Paris')).rejects.toMatchObject({
      statusCode: 502,
      code: 'GEOCODING_UNAVAILABLE',
    });
    await expect(invalidPayload.searchPlaces('Paris')).rejects.toMatchObject({
      statusCode: 502,
      code: 'GEOCODING_UNAVAILABLE',
    });
  });

  it('returns 502 when no API key is configured', async () => {
    let fetchCalled = false;
    const adapter = createGeoapifyAdapter({
      fetcher: async () => {
        fetchCalled = true;
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      },
      getApiKey: () => '',
    });

    await expect(adapter.searchPlaces('Paris')).rejects.toMatchObject({
      statusCode: 502,
      code: 'GEOCODING_UNAVAILABLE',
    });
    expect(fetchCalled).toBe(false);
  });
});
