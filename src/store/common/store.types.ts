import type { Request } from 'express';

/** The signed-in mobile customer, attached to the request by the customer-jwt strategy. */
export interface AuthenticatedCustomer {
  id: string;
  email: string;
  name: string;
  /** Whether the customer confirmed their email address. */
  emailVerified?: boolean;
}

export interface CustomerRequest extends Request {
  requestId?: string;
  user?: AuthenticatedCustomer;
}

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: string | undefined): value is string =>
  typeof value === 'string' && UUID_PATTERN.test(value);
