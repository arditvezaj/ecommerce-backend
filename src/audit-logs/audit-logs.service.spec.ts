import { AuditLogsService } from './audit-logs.service';

describe('AuditLogsService', () => {
  it('writes audit entries with actor, action, module, and request context', async () => {
    const create = jest.fn().mockResolvedValue({ id: 'audit-1' });
    const service = new AuditLogsService({ auditLog: { create } } as any);

    await service.write({
      actorId: 'user-1',
      action: 'export',
      module: 'products',
      requestId: 'req-1',
      metadata: { count: 2 },
    });

    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: 'user-1',
        action: 'export',
        module: 'products',
        requestId: 'req-1',
        metadata: { count: 2 },
      }),
    });
  });
});
