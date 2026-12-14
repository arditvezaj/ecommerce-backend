import { PermissionsService } from './permissions.service';

describe('PermissionsService', () => {
  const service = new PermissionsService({} as any);

  it('allows explicit action grants', () => {
    expect(
      service.hasPermission({ products: { view: true } }, 'products', 'view'),
    ).toBe(true);
  });

  it('treats manage as a module-wide grant', () => {
    expect(
      service.hasPermission(
        { products: { manage: true } },
        'products',
        'delete',
      ),
    ).toBe(true);
  });

  it('denies missing grants', () => {
    expect(service.hasPermission({}, 'orders', 'view')).toBe(false);
  });
});
