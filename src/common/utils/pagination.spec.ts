import { collectionResponse } from './pagination';

describe('pagination utilities', () => {
  it('wraps collection responses in the frontend meta shape', () => {
    expect(
      collectionResponse([{ id: 1 }], 21, {
        page: 2,
        pageSize: 10,
        sortDirection: 'desc',
      }),
    ).toEqual({
      data: [{ id: 1 }],
      meta: {
        page: 2,
        pageSize: 10,
        totalItems: 21,
        totalPages: 3,
      },
    });
  });
});
