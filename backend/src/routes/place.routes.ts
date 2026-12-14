import { Router } from 'express';
import { geoapifyAdapter } from '../adapters/geoapify.adapter.ts';
import { createPlaceController } from '../controllers/place.controller.ts';
import { requireAuth } from '../middlewares/requireAuth.ts';
import { validate } from '../middlewares/validate.ts';
import { createPlaceService } from '../services/place.service.ts';
import { placeSearchQuerySchema } from '../validators/place.validators.ts';

const router = Router();
const placeController = createPlaceController(
  createPlaceService({ geocodingAdapter: geoapifyAdapter }),
);

router.get(
  '/search',
  requireAuth,
  validate(placeSearchQuerySchema, 'query'),
  placeController.search,
);

export default router;
