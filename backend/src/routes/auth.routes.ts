import { Router } from 'express';
import { createAuthController } from '../controllers/auth.controller.ts';
import { createRateLimiter } from '../middlewares/rateLimit.ts';
import { requireAuth } from '../middlewares/requireAuth.ts';
import { validate } from '../middlewares/validate.ts';
import { createAuthService, userModel } from '../services/auth.service.ts';
import { loginSchema, registerSchema } from '../validators/auth.validators.ts';

const router = Router();

const authController = createAuthController(createAuthService({ userModel }));

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.AUTH_RATE_LIMIT) || 10,
});

router.post(
  '/register',
  authLimiter,
  validate(registerSchema),
  authController.register,
);
router.post('/login', authLimiter, validate(loginSchema), authController.login);
router.post('/logout', requireAuth, authController.logout);
router.get('/me', requireAuth, authController.me);

export default router;
