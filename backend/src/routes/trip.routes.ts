import { Router } from 'express';
import { createInvitationController } from '../controllers/invitation.controller.ts';
import { createProposalController } from '../controllers/proposal.controller.ts';
import { createTripController } from '../controllers/trip.controller.ts';
import { requireAuth } from '../middlewares/requireAuth.ts';
import { validate } from '../middlewares/validate.ts';
import {
  createInvitationService,
  invitationModel,
} from '../services/invitation.service.ts';
import {
  createProposalService,
  proposalModel,
} from '../services/proposal.service.ts';
import { createTripService, tripModel } from '../services/trip.service.ts';
import { invitationParamsSchema } from '../validators/invitation.validators.ts';
import {
  createProposalSchema,
  proposalParamsSchema,
  proposalVoteParamsSchema,
  proposalResolutionSchema,
  proposalVoteSchema,
} from '../validators/proposal.validators.ts';
import {
  createTripSchema,
  tripParamsSchema,
  updateTripSchema,
} from '../validators/trip.validators.ts';

const router = Router();

const tripController = createTripController(createTripService({ tripModel }));
const invitationController = createInvitationController(
  createInvitationService({ invitationModel }),
);
const proposalController = createProposalController(
  createProposalService({ proposalModel }),
);

// Every trip route requires a session: forgetting it on a new route is hard.
router.use(requireAuth);

router.post('/', validate(createTripSchema), tripController.create);

router.get('/', tripController.list);

router
  .route('/:tripId')
  .all(validate(tripParamsSchema, 'params'))
  .patch(validate(updateTripSchema), tripController.update)
  .delete(tripController.delete);

router.delete(
  '/:tripId/membership',
  validate(tripParamsSchema, 'params'),
  tripController.leave,
);

router.get(
  '/:tripId/itinerary',
  validate(proposalParamsSchema, 'params'),
  proposalController.listApproved,
);

router.get(
  '/:tripId/itinerary.ics',
  validate(proposalParamsSchema, 'params'),
  proposalController.exportItinerary,
);

router.get(
  '/:tripId/proposals',
  validate(proposalParamsSchema, 'params'),
  proposalController.listAll,
);

router.post(
  '/:tripId/proposals',
  validate(proposalParamsSchema, 'params'),
  validate(createProposalSchema),
  proposalController.create,
);

router.delete(
  '/:tripId/proposals/:proposalId',
  validate(proposalVoteParamsSchema, 'params'),
  proposalController.remove,
);

router.post(
  '/:tripId/proposals/:proposalId/vote',
  validate(proposalVoteParamsSchema, 'params'),
  validate(proposalVoteSchema),
  proposalController.vote,
);

router.post(
  '/:tripId/proposals/:proposalId/close',
  validate(proposalVoteParamsSchema, 'params'),
  proposalController.closeVoting,
);

router.post(
  '/:tripId/proposals/:proposalId/resolve',
  validate(proposalVoteParamsSchema, 'params'),
  validate(proposalResolutionSchema),
  proposalController.resolveTie,
);

router
  .route('/:tripId/invitation')
  .all(validate(invitationParamsSchema, 'params'))
  .get(invitationController.getStatus)
  .post(invitationController.generate)
  .delete(invitationController.revoke);

export default router;
