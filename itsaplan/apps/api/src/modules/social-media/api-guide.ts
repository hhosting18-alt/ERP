// The Social Media section of the API reference (/docs and the in-app API page).
export const SOCIAL_MEDIA_API_GUIDE = `Every project can have a **Social Media workspace**: a Postiz organization that the ERP creates and keeps in step with the project's members. The workspace opens at \`/social-media\` on the web app's own domain. Postiz keeps its own database; the ERP reaches it only through the calls below.

## Who has access

Access is **role based** and is checked on the server on every request.

| Project standing | Social Media | Role in Postiz |
| --- | --- | --- |
| Project owner | always | Admin |
| Member whose role grants \`social_media.edit\` | yes | Admin |
| Member whose role grants \`social_media.read\` | yes | User |
| Any other member, agent bot users, deactivated accounts | no | — |

A member without a role uses the team's default role. Grant access in **Account → Teams → your team → Roles** (the *Social media* row of the matrix), then assign the role on the project's **Members** page. **Settings → Social Media** lists who has access now.

Turning the workspace on or off is a project-settings action: a project owner, or an owner or manager of the team that owns the project.

## Lifecycle

1. \`PUT /projects/{projectKey}/social-media\` with \`{ "enabled": true }\` records the request. The worker then creates the Postiz organization and adds the members, usually within seconds. An unreachable Postiz never fails this call; it is retried with backoff.
2. \`GET /projects/{projectKey}/social-media\` reports \`status\` (\`PENDING\`, \`PROVISIONING\`, \`ACTIVE\`, \`FAILED\`, \`DISABLED\`, \`ARCHIVED\`) and \`pending\` while a change is on its way.
3. Membership, role and account changes reach Postiz on their own: database triggers mark the project, and the next sync applies the full member list. A removed member loses Postiz access on that sync.
4. \`{ "enabled": false }\` closes the workspace to every member and keeps its posts and connected accounts. Deleting the project archives the organization.

## Opening the workspace

\`POST /projects/{projectKey}/social-media/launch\` selects the project's organization for the user and answers \`{ url }\`. The browser navigates there and Postiz signs the user in through the ERP; no second password exists. The call answers **409** \`SOCIAL_MEDIA_SYNCING\` while the user's access has not reached Postiz yet.

## Sign-in endpoints

\`/social-media/oauth/authorize\`, \`/token\` and \`/userinfo\` are an OAuth 2.0 authorization-code provider for **one client, Postiz**, configured from the instance environment. They issue a code only to a signed-in user with active Social Media access, and only for Postiz's registered redirect URI. They are not meant for other clients.

## What is not here

Posts, schedules, social accounts, their tokens, analytics and media stay in Postiz and are managed in the workspace itself. The ERP stores only which Postiz organization and user belong to each project and person.`;
