with approved_roots as (
  update public.family_account_invites invite
  set
    status = 'approved',
    approved_at = coalesce(invite.approved_at, invite.first_login_at, now())
  from public.family_profiles profile
  where profile.slug = invite.profile_slug
    and profile.slug in (
      'atam-david',
      'enang-tiana-lasib',
      'lamfana-tiana-tok',
      'gusting-tiana',
      'gumising-tiana',
      'fening-tiana-lawian',
      'miguel-tiana',
      'lita-tiana-tubong'
    )
    and profile.role = 'member'
    and profile.account_status = 'active'
    and profile.family_root_slug = profile.slug
    and invite.status = 'awaiting_creator_approval'
    and invite.must_change_password = false
  returning invite.profile_slug, invite.recipient_auth_user_id
)
insert into public.account_activity (
  actor_auth_user_id,
  actor_profile_slug,
  target_profile_slug,
  action,
  details
)
select
  approved_roots.recipient_auth_user_id,
  approved_roots.profile_slug,
  approved_roots.profile_slug,
  'family_account_approved',
  jsonb_build_object('method', 'automatic_family_root_access')
from approved_roots;
