import { Router } from 'express';
import { nominatimAdapter } from '../adapters/nominatim.adapter.ts';
import { createPlaceController } from '../controllers/place.controller.ts';
import { requireAuth } from '../middlewares/requireAuth.ts';
import { validate } from '../middlewares/validate.ts';
import { createPlaceService } from '../services/place.service.ts';
import { placeSearchQuerySchema } from '../validators/place.validators.ts';

const router = Router();
const placeController = createPlaceController(
  createPlaceService({ geocodingAdapter: nominatimAdapter }),
);

router.get(
  '/search',
  requireAuth,
  validate(placeSearchQuerySchema, 'query'),
  placeController.search,
);

export default router;
