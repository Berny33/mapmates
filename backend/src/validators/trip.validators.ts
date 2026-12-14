import { z } from 'zod';

export const createTripSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    destination: z.string().trim().min(1).max(100),
    startDate: z.iso.date(),
    endDate: z.iso.date(),
    type: z.enum(['solo', 'collaborative']),
  })
  .refine((trip) => trip.endDate >= trip.startDate, {
    message: 'End date must not be before start date',
    path: ['endDate'],
  });

export const tripParamsSchema = z.object({
  tripId: z.uuid(),
});

export const updateTripSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(100).optional(),
    destination: z.string().trim().min(1).max(100).optional(),
    startDate: z.iso.date().optional(),
    endDate: z.iso.date().optional(),
    type: z.never().optional(),
    confirmOutOfRangeProposalDeletion: z.boolean().optional(),
    expectedOutOfRangeProposalCount: z.number().int().nonnegative().optional(),
  })
  .superRefine((trip, context) => {
    if (
      trip.name === undefined &&
      trip.destination === undefined &&
      trip.startDate === undefined &&
      trip.endDate === undefined
    ) {
      context.addIssue({
        code: 'custom',
        message: 'At least one trip field must be provided',
      });
    }

    if (
      trip.startDate !== undefined &&
      trip.endDate !== undefined &&
      trip.endDate < trip.startDate
    ) {
      context.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: 'End date must not be before start date',
      });
    }

    if (
      trip.confirmOutOfRangeProposalDeletion === true &&
      trip.expectedOutOfRangeProposalCount === undefined
    ) {
      context.addIssue({
        code: 'custom',
        path: ['expectedOutOfRangeProposalCount'],
        message: 'The confirmed proposal count is required',
      });
    }

    if (
      trip.confirmOutOfRangeProposalDeletion !== true &&
      trip.expectedOutOfRangeProposalCount !== undefined
    ) {
      context.addIssue({
        code: 'custom',
        path: ['expectedOutOfRangeProposalCount'],
        message: 'A proposal count requires explicit deletion confirmation',
      });
    }
  });

export type CreateTripInput = z.infer<typeof createTripSchema>;
export type UpdateTripInput = z.infer<typeof updateTripSchema>;
