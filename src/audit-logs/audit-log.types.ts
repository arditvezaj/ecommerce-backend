export interface AuditLogInput {
  actorId?: string;
  action?: string;
  module?: string;
  targetId?: string;
  targetLabel?: string;
  metadata?: Record<string, unknown>;
  ip?: string;
  requestId?: string;
}
