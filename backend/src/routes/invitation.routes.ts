import { Router } from 'express';
import { createInvitationController } from '../controllers/invitation.controller.ts';
import { requireAuth } from '../middlewares/requireAuth.ts';
import { validate } from '../middlewares/validate.ts';
import {
  createInvitationService,
  invitationModel,
} from '../services/invitation.service.ts';
import { invitationTokenParamsSchema } from '../validators/invitation.validators.ts';

const router = Router();
const invitationController = createInvitationController(
  createInvitationService({ invitationModel }),
);

router
  .route('/:token')
  .all(requireAuth, validate(invitationTokenParamsSchema, 'params'))
  .get(invitationController.preview);

router.post(
  '/:token/join',
  requireAuth,
  validate(invitationTokenParamsSchema, 'params'),
  invitationController.join,
);

export default router;
