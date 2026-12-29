# Supabase setup

1. Create a Supabase project.
2. Open the Supabase SQL Editor.
3. Run `migration.sql`.
4. Run `seed.sql`.
5. In Supabase **Authentication → Users**, create the Super Admin Auth user with email `admin@fanyawan-davi-fam.local` and create/link any existing member accounts.
6. Link the Auth users to family profiles by matching the Super Admin email or each member's `<slug>.fanyawan-davi-fam@gmail.com` address to `auth.users.email`.
7. Keep `role = 'super_admin'` only on the Super Admin profile.
8. Run `account-management-migration.sql` to enable reversible account disabling and the audit history.
9. Run `family-parent-assignments-migration.sql` to enable Super Admin parent/child assignments and reciprocal profile links.
10. Run `profile-photo-storage-migration.sql` to create the public photo bucket and owner-only upload/delete policies.
11. Run `family-account-invites-migration.sql` to enable member-created accounts and approval gating.
12. Run `family-account-service-role-migration.sql` to grant the Edge Function its required table and sequence access.
13. Run `family-social-migration.sql` to enable the private family feed, stories, messaging, presence, calls, live sessions, and media bucket.
14. Run `family-branch-isolation-migration.sql` to create the eight independent family roots, link the known Miguel branch, and restrict family-home social data to each root.
15. Run `family-account-password-reset-migration.sql` to allow password-reset events in the account audit trail.
16. Run `family-root-auto-approval-migration.sql` to automatically approve root-family accounts that have already completed their first password setup.
17. Deploy `functions/family-account-invites/index.ts` as the `family-account-invites` Edge Function with JWT verification enabled.

Use the Supabase **Project URL** and **publishable/anon key** in the static website.
Never commit or expose the `service_role` key or Facebook App Secret.

After creating the Auth users, link them with the SQL Editor:

```sql
update public.family_profiles as p
set auth_user_id = u.id
from auth.users as u
where p.auth_user_id is null
  and lower(u.email) = case
    when p.slug = 'super-admin' then 'admin@fanyawan-davi-fam.local'
    else lower(p.slug || '.fanyawan-davi-fam@gmail.com')
  end;
```

The shared family login accepts `admin` or `super admin` as the Super Admin username. Each Super Admin login must have its own `family_profiles` row with `role = 'super_admin'`, a unique slug, and its Auth user linked in `auth_user_id`. Add that login to `superAdminAccount` in `auth/login.html`; its email is used for Supabase Auth sign-in.

Super Admins can assign one or more parent profiles to each child from the account dashboard. Each assignment creates both the child's parent link and the parent's child link in one database transaction. The linked parent's full name is accepted as a family username for that child, provided the child has an active login account. The Super Admin sidebar also builds a family tree from sibling, spouse, and child relationships. Selecting a family member opens a form to add a spouse or child (add grandchildren under their parent); saved relatives can then receive login accounts from the same view.

The Super Admin dashboard can edit member profile details, disable and recover member accounts, reset active family account passwords, and review sign-in and profile/family changes. A password reset creates a unique temporary password and requires the member to set a new password at the next sign-in. The eight family roots are automatically approved after completing password setup; other relatives still need approval from the creator or Super Admin. Password-reset events are recorded in the audit trail. Disabling is reversible and keeps the Auth user and profile record; the family website denies disabled accounts access and hides their profile publicly. Permanent Auth-user deletion and login-email changes are not available from the static website because it must never contain a Supabase service-role key.

The audit history starts when `account-management-migration.sql` is applied. It cannot show sign-ins or edits made before that migration.

Family data uses `public.family_profiles` and `public.family_profile_relations` so it remains separate from other applications' `public.profiles` table in the shared Supabase project.

The public site uses a publishable key only. Auth-user creation and password changes for family accounts run through the authenticated `family-account-invites` Edge Function; its service-role credential must remain in Supabase's server-side environment and must never be added to static pages. No email is sent: the account creator receives a randomly generated temporary password once, gives it privately to the relative, and approves access after the relative sets a new password. Super Admins can create accounts for family profiles from the family tree, reset active account passwords from Manage accounts, and approve first-access requests; member-created accounts remain limited to relatives linked to that member. Account creation, password resets, approval requests, and approvals appear in the Super Admin audit trail.

Every active `family_profiles` member can use the shared public website at `auth/profile.html?slug=<profile-slug>`. The member dashboard's **View My Website** button opens that page; Home, About, Family, Education, Experience, Skills, Projects, and Accounts appear in one continuous scroll without section navigation. The language selector and light/dark toggle apply across the whole page and remember the visitor's choices. Optional **Account Login** is at the bottom. Newly added active member rows appear in `auth/members.html` automatically, without creating separate page files. The Pages workflow refreshes the sitemap from active profiles nightly, and the public directory also lists active profiles automatically. Google controls when and whether it indexes each profile, so search visibility is not immediate or guaranteed.

The family app is installable as a Progressive Web App from `auth/login.html`. Android and desktop Chrome/Edge can offer an install prompt; on iPhone or iPad, use the browser's Share menu and choose **Add to Home Screen**. In the family-home account menu, **Update Current Version** checks for and stages the latest app shell, then switches versions and reloads only after the member confirms. Public static app files are cached by version to keep the current interface until then; private family data and API responses are never cached, so an internet connection is still required. It does not replace an App Store/Play Store native app.

Family members can upload or replace their own JPG, PNG, or WebP profile picture (maximum 5 MB) from **My Profile**. Photos are publicly viewable on profiles; storage uploads and deletion are restricted to the active member's own profile folder. Super Admin accounts do not use the member photo uploader.

After applying `family-social-migration.sql` and `family-branch-isolation-migration.sql`, member sign-ins open the family-only home at `auth/family-home.html`. Family posts, stories, messages, groups, calls, live sessions, media, and the family tree are limited by database RLS to the member's assigned root branch. The eight root profiles are created without logins; a Super Admin can use **Create Login Account** on a root's family tree card. The app creates a temporary password for the Super Admin to share privately. The root member must change it and receive approval before using the family home. Profile and family editing remain on the separate member dashboard. The feed allows one post per member until that post is deleted; each post can include one photo (up to 5 MB) or one video (up to 15 MB). Stories last 24 hours and each member can have one current story. Private feed media can only be signed for approved accounts in the same family branch and is removed when its post or story is deleted. Messages are text-only and limited to 2,000 characters. One-to-one video calls and live sessions use peer-to-peer WebRTC and are not recorded or stored; some restrictive networks may require a TURN relay that this free setup does not include. A finished live session must be deleted before its owner can start another.

After a root member changes their temporary password, the account is approved automatically and opens the Family Home. **Family Tree** then lets them add a spouse or child to their own profile. They can add grandchildren under their direct children's profiles, and create login accounts for linked relatives from the tree. The member who creates a relative's login receives its temporary password and approves that relative's first access after the password is changed. Realtime presence, call signaling, and live signaling use private channels with branch-scoped authorization.

Recommended auth model:
- Email or password sign-in for each profile
- Super Admin is a separate account
- Members update only their own profile relation
- Public profile pages use read-only policies
