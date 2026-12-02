import type { Request, Response } from 'express';
import type { TripService } from '../services/trip.service.ts';
import { getAuthenticatedUserId } from '../utils/session.ts';

export function createTripController(tripService: TripService) {
  return {
    async create(req: Request, res: Response): Promise<void> {
      const trip = await tripService.createTrip(
        getAuthenticatedUserId(req),
        req.body,
      );

      res.status(201).json(trip);
    },

    async list(req: Request, res: Response): Promise<void> {
      const trips = await tripService.listTrips(getAuthenticatedUserId(req));

      res.status(200).json(trips);
    },
  };
}
