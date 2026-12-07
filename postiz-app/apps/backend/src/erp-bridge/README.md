# Zescorp ERP integration

Local changes to Postiz so it runs inside the ERP at `<ERP web>/social-media` and
takes its users, organizations and sign-in from the ERP. Re-apply them after an
upstream update (the ERP repository's installer does it and reports conflicts).

Base: Postiz v1.47.0, commit 60431b082c27209662d06e6b6ae90244b46cbdc1.

## erp-bridge module (this folder, plus one import in `app.module.ts`)

- `PUT /erp-bridge/v1/organizations/:id` (Bearer `POSTIZ_ERP_BRIDGE_TOKEN`): sets one
  organization to the state the ERP sends — name, active, archived, members. Users are
  `GENERIC` provider users whose `providerId` is the ERP user id (the OIDC `sub`).
  Members not in the list are removed. `active: false` disables every membership and
  keeps the data; `archived: true` also sets `deletedAt`.
- `GET /erp-bridge/sso/start`: sets the `oauth_state` cookie and redirects to the
  GENERIC provider's authorize URL, like the login page button does.

The module answers 404 while `POSTIZ_ERP_BRIDGE_TOKEN` is unset.

## Base path (`NEXT_PUBLIC_BASE_PATH`, empty = upstream behaviour)

- `apps/frontend/next.config.js` — `basePath` from the build argument.
- `Dockerfile.dev` — `ARG NEXT_PUBLIC_BASE_PATH`.
- `var/docker/nginx.conf` — `/social-media/api/` and `/social-media/uploads/`
  beside the root routes (the prefix is fixed there; keep it equal to the build arg).
- `libraries/helpers/src/utils/base.path.ts` — `basePath` / `withBasePath()`.
- Frontend files where a root path is not prefixed by Next itself: static files
  (`/icons/…`, `/no-picture.jpg`, `/favicon.ico`, …) wrapped in `withBasePath()`,
  `window.location.href` / `window.open` prefixed with `basePath`, the Tailwind
  login background images, and `apps/frontend/src/proxy.ts`, whose redirects are
  built from `FRONTEND_URL` because behind the ERP the request host is internal.
  `<Link>`, `router.push` and `redirect()` need nothing: Next adds the base path.
- `apps/frontend/src/proxy.ts` — with `POSTIZ_ERP_SSO_AUTO=true` the login screen
  redirects straight to `/erp-bridge/sso/start`.

To find a root path added upstream after an update:

    grep -rnE "(src|href)=\"/|window\.location\.href *= *['\`]/|window\.open\(['\`]/|new URL\(['\`]/" apps/frontend/src libraries/react-shared-libraries/src

## Upstream behaviour relied on

- `AuthMiddleware` reloads the user's organizations from the database on every
  request and ignores disabled memberships.
- The `showorg` cookie is honoured only for an organization the user belongs to.
- `OauthProvider` (GENERIC) uses `${FRONTEND_URL}/settings` as redirect_uri and reads
  `sub` and `email` from userinfo; `AuthService.checkExists` finds the user by
  `(sub, GENERIC)`.
