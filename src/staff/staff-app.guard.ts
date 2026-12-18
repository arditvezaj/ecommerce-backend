import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { RequestWithContext } from '../common/types';

/** Role that works only in the web admin panel, never in the staff app. */
export const PANEL_ONLY_ROLE = 'Administrator';

export const PANEL_ONLY_MESSAGE =
  'Administrators use the web admin panel. Staff mode in the app is for managers, workers and interns.';

export const isPanelOnly = (roleName: string | undefined) =>
  roleName === PANEL_ONLY_ROLE;

/**
 * Runs after JwtAuthGuard on staff-app routes: keeps administrator accounts
 * out of the mobile staff mode, as agreed (admins work in the web panel).
 */
@Injectable()
export class StaffAppGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<RequestWithContext>();
    if (isPanelOnly(request.user?.roleName)) {
      throw new ForbiddenException(PANEL_ONLY_MESSAGE);
    }
    return true;
  }
}
