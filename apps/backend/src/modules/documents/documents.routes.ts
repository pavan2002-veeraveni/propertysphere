import { Router, Request, Response, NextFunction } from 'express';
import { DocumentCategory } from '@prisma/client';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate } from '../../middleware/auth';
import { assertDocumentAccess, getAuthorizedPropertyIds, isAdmin } from '../../utils/authorization';
import { paramStr } from '../../utils/pagination';
import { ValidationError } from '../../utils/errors';
import { StorageAdapter } from '../../integrations';
import { AuditService } from '../audit/audit.service';

const router = Router();

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new ValidationError(`Unsupported file MIME type: ${file.mimetype}`));
      return;
    }
    cb(null, true);
  },
});

const jsonDocSchema = z.object({
  title: z.string().min(2).max(255),
  category: z.nativeEnum(DocumentCategory).default(DocumentCategory.OTHER),
  propertyId: z.string().uuid().optional(),
  unitId: z.string().uuid().optional(),
  leaseId: z.string().uuid().optional(),
  applicationId: z.string().uuid().optional(),
  maintenanceRequestId: z.string().uuid().optional(),
  isPrivate: z.boolean().default(true),
  contentBase64: z.string().optional(),
  mimeType: z.string().default('application/pdf'),
});

router.post(
  '/',
  authenticate,
  upload.single('file'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = jsonDocSchema.parse({
        title: req.body.title ?? req.file?.originalname ?? 'Untitled Document',
        category: req.body.category ?? DocumentCategory.OTHER,
        propertyId: req.body.propertyId,
        unitId: req.body.unitId,
        leaseId: req.body.leaseId,
        applicationId: req.body.applicationId,
        maintenanceRequestId: req.body.maintenanceRequestId,
        isPrivate: req.body.isPrivate !== undefined ? req.body.isPrivate === true || req.body.isPrivate === 'true' : true,
        contentBase64: req.body.contentBase64,
        mimeType: req.file?.mimetype ?? req.body.mimeType ?? 'application/pdf',
      });

      if (!ALLOWED_MIME_TYPES.has(parsed.mimeType)) {
        throw new ValidationError(`Unsupported MIME type: ${parsed.mimeType}`);
      }

      const buffer = req.file
        ? req.file.buffer
        : parsed.contentBase64
          ? Buffer.from(parsed.contentBase64, 'base64')
          : Buffer.from(`PropertySphere synthetic document: ${parsed.title}`, 'utf-8');

      const storageKey = `docs/${req.user!.id}/${uuidv4()}-${parsed.title.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const stored = await StorageAdapter.putObject(storageKey, buffer);

      const doc = await prisma.$transaction(async (tx) => {
        const created = await tx.document.create({
          data: {
            ownerId: req.user!.id,
            propertyId: parsed.propertyId,
            unitId: parsed.unitId,
            maintenanceRequestId: parsed.maintenanceRequestId,
            title: parsed.title,
            category: parsed.category,
            storageKey: stored.storageKey,
            mimeType: parsed.mimeType,
            sizeBytes: stored.sizeBytes,
            checksumSha256: stored.checksumSha256,
            isPrivate: parsed.isPrivate,
          },
        });

        if (parsed.leaseId) {
          await tx.leaseDocument.create({
            data: { leaseId: parsed.leaseId, documentId: created.id },
          });
        }
        if (parsed.applicationId) {
          await tx.applicationDocument.create({
            data: { applicationId: parsed.applicationId, documentId: created.id },
          });
        }

        await AuditService.log(
          {
            actorId: req.user!.id,
            action: 'DOCUMENT_UPLOADED',
            entityType: 'Document',
            entityId: created.id,
            requestId: req.requestId,
            after: { title: created.title, isPrivate: created.isPrivate },
          },
          tx,
        );

        return created;
      });

      res.status(201).json({ success: true, data: doc, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get('/', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const propertyIds = await getAuthorizedPropertyIds(req.user!);

    const docs = await prisma.document.findMany({
      where: isAdmin(req.user!)
        ? { deletedAt: null }
        : {
            deletedAt: null,
            OR: [
              { ownerId: req.user!.id },
              { isPrivate: false },
              { permissions: { some: { userId: req.user!.id, canRead: true } } },
              { leaseLinks: { some: { lease: { OR: [{ primaryTenantId: req.user!.id }, { ownerId: req.user!.id }] } } } },
              { applicationLinks: { some: { application: { applicantId: req.user!.id } } } },
              ...(propertyIds && propertyIds.length > 0 ? [{ propertyId: { in: propertyIds } }] : []),
            ],
          },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ success: true, data: docs, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doc = await assertDocumentAccess(req.user!, paramStr(req));
    res.json({ success: true, data: doc, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/download', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doc = await assertDocumentAccess(req.user!, paramStr(req));
    const bytes = await StorageAdapter.getObject(doc.storageKey);
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${doc.title}"`);
    res.send(bytes);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doc = await assertDocumentAccess(req.user!, paramStr(req), true);
    await prisma.document.update({
      where: { id: doc.id },
      data: { deletedAt: new Date() },
    });
    await AuditService.log({
      actorId: req.user!.id,
      action: 'DOCUMENT_DELETED',
      entityType: 'Document',
      entityId: doc.id,
      requestId: req.requestId,
    });
    res.json({ success: true, data: { deleted: true }, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

export default router;
