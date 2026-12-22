import type { AuditLogInput } from '../audit-logs/audit-log.types';
import type { RequestWithContext } from './types';

/** The signed-in staff member; routes using it are behind JwtAuthGuard. */
export const actorId = (req: RequestWithContext) => req.user!.id;

/** Who did it and from where, for the audit log. */
export const auditFrom = (req: RequestWithContext): AuditLogInput => ({
  actorId: actorId(req),
  requestId: req.requestId,
  ip: req.ip,
});
