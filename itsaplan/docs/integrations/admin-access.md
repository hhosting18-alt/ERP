# Admin access (Zescorp, admin-access.patch)

The instance admin (god mode) controls who can reach what directly, without invites.

## Where

God mode, then Users, then click a person. Their panel has:

- **Features**: per-person switches. Today one: *Pricing engine: Studio setup*
  (team, salaries, rate cards, terms). The admin always has it; everyone else only
  when switched on. Without it the Pricing engine still quotes, but the Studio setup
  tab is hidden and the api refuses Studio saves (403).
- **Projects**: every project on the instance. Per project: No access / Member /
  Owner, the team role a member is on, and *Custom for this person*, which writes
  their own role in that team, named `Personal · <email>`. A personal role nobody
  uses any more is deleted automatically.
- **Tools**: copy access from another person (add or replace), make someone member
  or owner of every project, set a new password (ends their sessions).

God mode, Users also has **Add person**: creates an account (confirmed address, own
team, password sign-in) for someone who has not signed up. The password is shown
once. They sign in on the login page; Register would say the address is taken.

Manage teams shows the admin a link to this page.

## Rules kept

- A project never loses its last owner.
- An AI agent is never an owner.
- Memberships created by SCIM are left to the identity provider.
- Joining a project puts the person in its team as a plain member; leaving the last
  project of a team takes that plain membership away again (owners and managers stay).

## Data

Table `user_feature_grant` (migration 0142): one row per person and feature.
Routes: `/god/access/...` in apps/api/src/modules/god-access, admin only.

## Limits

The Pricing engine computes prices in the browser from the team's costs, so hiding
the Studio setup hides the screen, not the numbers in the page data.
