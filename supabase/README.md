# Supabase setup

1. Create a Supabase project.
2. Open the Supabase SQL Editor.
3. Run `migration.sql`.
4. Run `seed.sql`.
5. Add an auth user for the Super Admin and each family/child profile.
6. Set `auth_user_id` on the matching row in `public.profiles`.
7. Set `role = 'super_admin'` on only the Super Admin profile.
8. Create a Storage bucket named `profile-photos` and allow public read access.

Use the Supabase **Project URL** and **publishable/anon key** in the static website.
Never commit or expose the `service_role` key or Facebook App Secret.

The shared family login accepts `admin` or `super admin` as the Super Admin username; select **Super Admin** and use the password for the Supabase Auth user `admin@fanyawan-davi-fam.local`.

Recommended auth model:
- Email or password sign-in for each profile
- Super Admin is a separate account
- Members update only their own profile relation
- Public profile pages use read-only policies
