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

describe('AuditLogsService presentation', () => {
  it('resolves actor names and target labels for the dashboard', async () => {
    const findMany = jest
      .fn()
      .mockResolvedValue([
        { id: 'user-1', name: 'Admin User', email: 'admin@ag-market.com' },
      ]);
    const service = new AuditLogsService({ user: { findMany } } as any);

    await expect(
      service.presentMany([
        { id: 'a', actorId: 'user-1', targetLabel: 'Hoodie' } as any,
        { id: 'b', actorId: null, targetId: 'x-1' } as any,
      ]),
    ).resolves.toEqual([
      expect.objectContaining({ actor: 'Admin User', target: 'Hoodie' }),
      expect.objectContaining({ actor: 'System', target: 'x-1' }),
    ]);
    expect(findMany).toHaveBeenCalledTimes(1);
  });
});
