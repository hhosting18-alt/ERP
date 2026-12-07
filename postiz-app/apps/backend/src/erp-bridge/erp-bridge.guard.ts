import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'crypto';
import { Request } from 'express';

// ERP integration (see README.md in this folder). The whole module answers 404
// while POSTIZ_ERP_BRIDGE_TOKEN is unset, so an install without the ERP is unchanged.
export const bridgeEnabled = () => !!process.env.POSTIZ_ERP_BRIDGE_TOKEN;

const digest = (value: string) => createHash('sha256').update(value).digest();

@Injectable()
export class ErpBridgeGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expected = process.env.POSTIZ_ERP_BRIDGE_TOKEN;
    if (!expected) {
      throw new NotFoundException();
    }
    const header =
      context.switchToHttp().getRequest<Request>().headers.authorization || '';
    const given = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!given || !timingSafeEqual(digest(given), digest(expected))) {
      throw new UnauthorizedException();
    }
    return true;
  }
}
