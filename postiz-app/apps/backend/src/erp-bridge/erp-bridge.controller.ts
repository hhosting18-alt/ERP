import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Put,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { OauthProvider } from '@gitroom/backend/services/auth/providers/oauth.provider';
import { getCookieUrlFromDomain } from '@gitroom/helpers/subdomain/subdomain.management';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';
import { bridgeEnabled, ErpBridgeGuard } from './erp-bridge.guard';
import {
  BridgeOrganizationState,
  ErpBridgeService,
} from './erp-bridge.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseState(body: any): BridgeOrganizationState {
  const ok =
    body &&
    typeof body.name === 'string' &&
    body.name.length > 0 &&
    typeof body.active === 'boolean' &&
    typeof body.archived === 'boolean' &&
    Array.isArray(body.members) &&
    body.members.every(
      (m: any) =>
        m &&
        typeof m.subject === 'string' &&
        m.subject.length > 0 &&
        typeof m.email === 'string' &&
        m.email.includes('@') &&
        typeof m.name === 'string' &&
        (m.role === 'ADMIN' || m.role === 'USER')
    );
  if (!ok) {
    throw new BadRequestException('Invalid organization state');
  }
  return {
    name: body.name.slice(0, 200),
    active: body.active,
    archived: body.archived,
    members: body.members.map((m: any) => ({
      subject: m.subject,
      email: m.email,
      name: m.name.slice(0, 200),
      role: m.role,
    })),
  };
}

@ApiExcludeController()
@Controller('/erp-bridge')
export class ErpBridgeController {
  constructor(private _service: ErpBridgeService) {}

  // Server to server, from the ERP api. Keep /api/erp-bridge/v1 off the public
  // reverse proxy as well.
  @UseGuards(ErpBridgeGuard)
  @Put('/v1/organizations/:id')
  applyOrganization(@Param('id') id: string, @Body() body: any) {
    if (!UUID.test(id)) {
      throw new BadRequestException('Invalid organization id');
    }
    return this._service.applyOrganization(id, parseState(body));
  }

  // The browser lands here from the ERP's "Open Social Media". It does what the login
  // page's GENERIC button does (auth.controller.ts oauthLink) and redirects instead
  // of answering the link, so no Postiz screen is shown.
  @Get('/sso/start')
  ssoStart(@Req() req: Request, @Res() res: Response) {
    if (!bridgeEnabled() || process.env.POSTIZ_GENERIC_OAUTH !== 'true') {
      throw new NotFoundException();
    }
    // A second start in the same browser (a double click, a second tab, or the
    // login screen sending the page here again while a sign-in is still on its
    // way back) must not replace the state the first one carries: its callback
    // would then fail with "Invalid state". A live state is reused instead. It
    // stays a per-browser nonce in an HttpOnly cookie, so the check keeps its
    // protection against a sign-in started by someone else.
    const existing = req.cookies?.oauth_state;
    const state =
      typeof existing === 'string' && /^login-[A-Za-z0-9]{16}$/.test(existing)
        ? existing
        : `login-${makeSecureId(16)}`;
    const secured = !process.env.NOT_SECURED
      ? { secure: true, httpOnly: true, sameSite: 'none' as const }
      : {};
    // Drop a host-only copy an older setup may have left: the browser would send
    // it first and the check reads the first one.
    res.clearCookie('oauth_state', { path: '/', ...secured });
    res.cookie('oauth_state', state, {
      domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
      path: '/',
      ...secured,
      expires: new Date(Date.now() + 1000 * 60 * 10),
    });
    res.redirect(302, new OauthProvider().generateLink({ state }));
  }
}
