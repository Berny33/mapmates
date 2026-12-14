import type { Request, Response } from 'express';
import type { TripService } from '../services/trip.service.ts';
import { AppError } from '../utils/AppError.ts';
import { getAuthenticatedUserId } from '../utils/session.ts';

function getTripId(req: Request): string {
  const tripId = req.params.tripId;

  if (typeof tripId !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid trip id');
  }

  return tripId;
}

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

    async update(req: Request, res: Response): Promise<void> {
      const trip = await tripService.updateTrip(
        getAuthenticatedUserId(req),
        getTripId(req),
        req.body,
      );

      res.status(200).json(trip);
    },

    async delete(req: Request, res: Response): Promise<void> {
      await tripService.deleteTrip(
        getAuthenticatedUserId(req),
        getTripId(req),
      );

      res.status(204).end();
    },

    async leave(req: Request, res: Response): Promise<void> {
      await tripService.leaveTrip(
        getAuthenticatedUserId(req),
        getTripId(req),
      );

      res.status(204).end();
    },
  };
}
