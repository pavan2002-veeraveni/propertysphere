import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AuthService } from './auth.service';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';

const router = Router();

const registerSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(8).max(128),
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  phone: z.string().max(30).optional(),
  role: z.enum(['PROSPECTIVE_TENANT', 'PROPERTY_OWNER', 'BROKER']).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

const forgotSchema = z.object({
  email: z.string().email(),
});

const resetSchema = z.object({
  token: z.string().min(10),
  newPassword: z.string().min(8).max(128),
});

router.post('/register', validate({ body: registerSchema }), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await AuthService.register(req.body);
    res.status(201).json({ success: true, data: result, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.post('/login', validate({ body: loginSchema }), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await AuthService.login({
      ...req.body,
      userAgent: req.header('user-agent'),
      ipAddress: req.ip,
    });
    res.json({ success: true, data: result, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', validate({ body: refreshSchema }), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await AuthService.refresh(req.body.refreshToken, req.header('user-agent'), req.ip);
    res.json({ success: true, data: result, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    await AuthService.logout(req.user!.id, req.body?.refreshToken);
    res.json({ success: true, data: { loggedOut: true }, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.post('/forgot-password', validate({ body: forgotSchema }), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await AuthService.forgotPassword(req.body.email);
    res.json({ success: true, data: result, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', validate({ body: resetSchema }), async (req: Request, res: Response, next: NextFunction) => {
  try {
    await AuthService.resetPassword(req.body.token, req.body.newPassword);
    res.json({ success: true, data: { reset: true }, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await AuthService.getMe(req.user!.id);
    res.json({ success: true, data: user, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

const updateMeSchema = z.object({
  firstName: z.string().min(1).max(100).optional(),
  lastName: z.string().min(1).max(100).optional(),
  phone: z.string().max(30).optional(),
  tenantProfile: z
    .object({
      employmentStatus: z.string().max(80).optional(),
      employerName: z.string().max(150).optional(),
      annualIncome: z.number().nonnegative().optional(),
      creditScoreBand: z.string().max(40).optional(),
      emergencyContactName: z.string().max(120).optional(),
      emergencyContactPhone: z.string().max(30).optional(),
    })
    .optional(),
});

router.patch('/me', authenticate, validate({ body: updateMeSchema }), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await AuthService.updateMe(req.user!.id, req.body);
    res.json({ success: true, data: user, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

export default router;
