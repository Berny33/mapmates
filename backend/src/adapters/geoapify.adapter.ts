import { z } from 'zod';
import { AppError } from '../utils/AppError.ts';

const MIN_REQUEST_INTERVAL_MS = 1000;
const MAX_RESULTS = 5;

const geoapifyResponseSchema = z.object({
  results: z.array(
    z.object({
      name: z.string().nullish(),
      formatted: z.string(),
      lat: z.number(),
      lon: z.number(),
    }),
  ),
});

export interface PlaceSearchResult {
  placeName: string;
  latitude: number;
  longitude: number;
}

export interface GeocodingAdapter {
  searchPlaces(query: string): Promise<PlaceSearchResult[]>;
}

interface GeoapifyAdapterDependencies {
  fetcher?: typeof fetch;
  getApiKey?: () => string | undefined;
  logger?: Pick<Console, 'error'>;
  now?: () => number;
}

export function createGeoapifyAdapter({
  fetcher = (...args) => fetch(...args),
  getApiKey = () => process.env.GEOAPIFY_API_KEY,
  logger = console,
  now = () => Date.now(),
}: GeoapifyAdapterDependencies = {}): GeocodingAdapter {
  let lastRequestAt: number | null = null;

  return {
    async searchPlaces(query: string): Promise<PlaceSearchResult[]> {
      const currentTime = now();
      if (
        lastRequestAt !== null &&
        currentTime - lastRequestAt < MIN_REQUEST_INTERVAL_MS
      ) {
        throw new AppError(
          429,
          'TOO_MANY_REQUESTS',
          'Please wait before searching for another place',
        );
      }

      const apiKey = getApiKey()?.trim();
      if (!apiKey) {
        throw new AppError(
          502,
          'GEOCODING_UNAVAILABLE',
          'Place search is not configured',
        );
      }

      lastRequestAt = currentTime;

      try {
        const url = new URL('https://api.geoapify.com/v1/geocode/search');
        url.searchParams.set('text', query);
        url.searchParams.set('format', 'json');
        url.searchParams.set('limit', String(MAX_RESULTS));
        url.searchParams.set('apiKey', apiKey);

        const response = await fetcher(url, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(5000),
        });

        if (!response.ok) {
          logger.error('Geoapify returned a non-success status', {
            status: response.status,
          });

          if (response.status === 429) {
            throw new AppError(
              429,
              'TOO_MANY_REQUESTS',
              'Place search rate limit exceeded',
            );
          }

          throw new AppError(
            502,
            'GEOCODING_UNAVAILABLE',
            'Place search is temporarily unavailable',
          );
        }

        let payload: unknown;
        try {
          payload = await response.json();
        } catch (error) {
          logger.error('Geoapify returned invalid JSON', {
            errorName: error instanceof Error ? error.name : typeof error,
          });
          throw new AppError(
            502,
            'GEOCODING_UNAVAILABLE',
            'Place search returned invalid results',
          );
        }

        const parsed = geoapifyResponseSchema.safeParse(payload);
        if (!parsed.success) {
          logger.error('Geoapify returned an invalid response payload');
          throw new AppError(
            502,
            'GEOCODING_UNAVAILABLE',
            'Place search returned invalid results',
          );
        }

        return parsed.data.results.flatMap((place) => {
          const latitude = place.lat;
          const longitude = place.lon;
          const placeName = (place.name?.trim() || place.formatted.trim())
            .slice(0, 200)
            .trim();

          if (
            !placeName ||
            !Number.isFinite(latitude) ||
            !Number.isFinite(longitude) ||
            latitude < -90 ||
            latitude > 90 ||
            longitude < -180 ||
            longitude > 180
          ) {
            return [];
          }

          return [{ placeName, latitude, longitude }];
        });
      } catch (error) {
        if (error instanceof AppError) {
          throw error;
        }

        logger.error('Geoapify request failed', {
          errorName: error instanceof Error ? error.name : typeof error,
        });

        throw new AppError(
          502,
          'GEOCODING_UNAVAILABLE',
          'Place search is temporarily unavailable',
        );
      }
    },
  };
}

export const geoapifyAdapter = createGeoapifyAdapter();
