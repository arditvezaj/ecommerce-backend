import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { CustomerRequest } from '../common/store.types';

export const CurrentCustomer = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) =>
    ctx.switchToHttp().getRequest<CustomerRequest>().user,
);
