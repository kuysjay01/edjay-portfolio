create table if not exists public.family_account_invites (
  id uuid primary key default gen_random_uuid(),
  profile_slug text not null unique references public.family_profiles(slug) on delete cascade,
  creator_profile_slug text not null references public.family_profiles(slug) on delete cascade,
  recipient_auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  status text not null default 'awaiting_first_login'
    check (status in ('awaiting_first_login', 'awaiting_creator_approval', 'approved')),
  must_change_password boolean not null default true,
  first_login_at timestamptz,
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists family_account_invites_creator_status_idx
  on public.family_account_invites (creator_profile_slug, status, created_at desc);

alter table public.family_account_invites enable row level security;
revoke all on table public.family_account_invites from anon, authenticated;
grant select on table public.family_account_invites to anon, authenticated;

drop policy if exists "Family account invite participants can read" on public.family_account_invites;
create policy "Family account invite participants can read"
on public.family_account_invites for select
to authenticated
using (
  recipient_auth_user_id = auth.uid()
  or exists (
    select 1
    from public.family_profiles creator
    where creator.slug = family_account_invites.creator_profile_slug
      and creator.auth_user_id = auth.uid()
      and creator.role = 'member'
      and creator.account_status = 'active'
  )
  or public.is_family_super_admin()
);

create or replace function public.has_family_account_access()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and not exists (
      select 1
      from public.family_account_invites invite
      where invite.recipient_auth_user_id = auth.uid()
        and (invite.status <> 'approved' or invite.must_change_password)
    );
$$;

revoke all on function public.has_family_account_access() from public, anon;
grant execute on function public.has_family_account_access() to authenticated;

drop policy if exists "Members update own profile" on public.family_profiles;
create policy "Members update own profile"
on public.family_profiles for update
to authenticated
using (
  auth.uid() = auth_user_id
  and account_status = 'active'
  and public.has_family_account_access()
)
with check (
  auth.uid() = auth_user_id
  and account_status = 'active'
  and public.has_family_account_access()
);

drop policy if exists "Members manage own relations" on public.family_profile_relations;
create policy "Members manage own relations"
on public.family_profile_relations for all
to authenticated
using (
  exists (
    select 1
    from public.family_profiles profile
    where profile.slug = family_profile_relations.profile_slug
      and profile.auth_user_id = auth.uid()
      and profile.account_status = 'active'
      and public.has_family_account_access()
  )
)
with check (
  exists (
    select 1
    from public.family_profiles profile
    where profile.slug = family_profile_relations.profile_slug
      and profile.auth_user_id = auth.uid()
      and profile.account_status = 'active'
      and public.has_family_account_access()
  )
);

drop policy if exists "Family members upload own profile photos" on storage.objects;
create policy "Family members upload own profile photos"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = (
    select profile.slug
    from public.family_profiles profile
    where profile.auth_user_id = auth.uid()
      and profile.role = 'member'
      and profile.account_status = 'active'
      and public.has_family_account_access()
  )
);

drop policy if exists "Family members delete own profile photos" on storage.objects;
create policy "Family members delete own profile photos"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = (
    select profile.slug
    from public.family_profiles profile
    where profile.auth_user_id = auth.uid()
      and profile.role = 'member'
      and profile.account_status = 'active'
      and public.has_family_account_access()
  )
);

alter table public.account_activity
  drop constraint if exists account_activity_action_check;

alter table public.account_activity
  add constraint account_activity_action_check
  check (
    action in (
      'login',
      'profile_updated',
      'account_deactivated',
      'account_restored',
      'family_relation_added',
      'family_relation_removed',
      'family_relation_updated',
      'family_account_created',
      'family_account_approval_requested',
      'family_account_approved'
    )
  );

notify pgrst, 'reload schema';
