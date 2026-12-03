import type { Request, Response } from 'express';
import type { ProposalService } from '../services/proposal.service.ts';
import { AppError } from '../utils/AppError.ts';
import { serializeItineraryToIcs } from '../utils/ical.ts';
import { getAuthenticatedUserId } from '../utils/session.ts';

function getTripId(req: Request): string {
  const tripId = req.params.tripId;
  if (typeof tripId !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid trip id');
  }

  return tripId;
}

function getProposalId(req: Request): string {
  const proposalId = req.params.proposalId;
  if (typeof proposalId !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid proposal id');
  }

  return proposalId;
}

export function createProposalController(proposalService: ProposalService) {
  return {
    async listAll(req: Request, res: Response): Promise<void> {
      const proposals = await proposalService.listAll(
        getAuthenticatedUserId(req),
        getTripId(req),
      );

      res.status(200).json(proposals);
    },

    async listApproved(req: Request, res: Response): Promise<void> {
      const proposals = await proposalService.listApproved(
        getAuthenticatedUserId(req),
        getTripId(req),
      );

      res.status(200).json(proposals);
    },

    async exportItinerary(req: Request, res: Response): Promise<void> {
      const proposals = await proposalService.listApproved(
        getAuthenticatedUserId(req),
        getTripId(req),
      );

      res
        .status(200)
        .set({
          'Content-Type': 'text/calendar; charset=utf-8',
          'Content-Disposition': 'attachment; filename="trip-itinerary.ics"',
        })
        .send(serializeItineraryToIcs(proposals));
    },

    async create(req: Request, res: Response): Promise<void> {
      const proposal = await proposalService.create(
        getAuthenticatedUserId(req),
        getTripId(req),
        req.body,
      );

      res.status(201).json(proposal);
    },

    async vote(req: Request, res: Response): Promise<void> {
      const result = await proposalService.vote(
        getAuthenticatedUserId(req),
        getTripId(req),
        getProposalId(req),
        req.body,
      );

      res.status(200).json(result);
    },

    async remove(req: Request, res: Response): Promise<void> {
      await proposalService.remove(
        getAuthenticatedUserId(req),
        getTripId(req),
        getProposalId(req),
      );

      res.status(204).end();
    },

    async closeVoting(req: Request, res: Response): Promise<void> {
      const result = await proposalService.closeVoting(
        getAuthenticatedUserId(req),
        getTripId(req),
        getProposalId(req),
      );

      res.status(200).json(result);
    },

    async resolveTie(req: Request, res: Response): Promise<void> {
      const result = await proposalService.resolveTie(
        getAuthenticatedUserId(req),
        getTripId(req),
        getProposalId(req),
        req.body,
      );

      res.status(200).json(result);
    },
  };
}
