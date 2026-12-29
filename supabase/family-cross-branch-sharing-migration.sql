create or replace function public.family_social_profile_is_active(target_slug text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.family_profiles profile
    where profile.slug = target_slug
      and profile.role = 'member'
      and profile.account_status = 'active'
      and profile.auth_user_id is not null
      and profile.family_root_slug = any (array[
        'atam-david',
        'enang-tiana-lasib',
        'lamfana-tiana-tok',
        'gusting-tiana',
        'gumising-tiana',
        'fening-tiana-lawian',
        'miguel-tiana',
        'lita-tiana-tubong'
      ]::text[])
      and exists (
        select 1
        from public.family_profiles viewer
        where viewer.slug = public.family_social_current_slug()
          and viewer.auth_user_id = auth.uid()
          and viewer.role = 'member'
          and viewer.account_status = 'active'
          and viewer.family_root_slug = any (array[
            'atam-david',
            'enang-tiana-lasib',
            'lamfana-tiana-tok',
            'gusting-tiana',
            'gumising-tiana',
            'fening-tiana-lawian',
            'miguel-tiana',
            'lita-tiana-tubong'
          ]::text[])
      )
      and not exists (
        select 1
        from public.family_account_invites invite
        where invite.profile_slug = profile.slug
          and (invite.status <> 'approved' or invite.must_change_password)
      )
  );
$$;

create or replace function public.family_social_branch_profiles()
returns table (
  slug text,
  full_name text,
  nickname text,
  photo_url text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select profile.slug, profile.full_name, profile.nickname, profile.photo_url
  from public.family_profiles profile
  where profile.role = 'member'
    and profile.account_status = 'active'
    and profile.auth_user_id is not null
    and profile.family_root_slug = any (array[
      'atam-david',
      'enang-tiana-lasib',
      'lamfana-tiana-tok',
      'gusting-tiana',
      'gumising-tiana',
      'fening-tiana-lawian',
      'miguel-tiana',
      'lita-tiana-tubong'
    ]::text[])
    and public.family_social_profile_is_active(public.family_social_current_slug())
    and public.family_social_profile_is_active(profile.slug)
  order by profile.full_name;
$$;

create or replace function public.family_social_branch_tree()
returns table (
  slug text,
  full_name text,
  nickname text,
  photo_url text,
  relationship text,
  family_root_slug text,
  has_login boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    profile.slug,
    profile.full_name,
    profile.nickname,
    profile.photo_url,
    profile.relationship,
    profile.family_root_slug,
    profile.auth_user_id is not null
  from public.family_profiles profile
  where profile.role = 'member'
    and profile.account_status = 'active'
    and profile.family_root_slug = any (array[
      'atam-david',
      'enang-tiana-lasib',
      'lamfana-tiana-tok',
      'gusting-tiana',
      'gumising-tiana',
      'fening-tiana-lawian',
      'miguel-tiana',
      'lita-tiana-tubong'
    ]::text[])
    and public.family_social_profile_is_active(public.family_social_current_slug())
    and (
      profile.auth_user_id is null
      or public.family_social_profile_is_active(profile.slug)
    )
  order by profile.full_name;
$$;

create or replace function public.family_social_branch_relationships()
returns table (
  id bigint,
  profile_slug text,
  related_slug text,
  related_name text,
  relation_type text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    relation.id,
    relation.profile_slug,
    relation.related_slug,
    relation.related_name,
    relation.relation_type
  from public.family_profile_relations relation
  join public.family_profiles profile on profile.slug = relation.profile_slug
  where profile.role = 'member'
    and profile.account_status = 'active'
    and profile.family_root_slug = any (array[
      'atam-david',
      'enang-tiana-lasib',
      'lamfana-tiana-tok',
      'gusting-tiana',
      'gumising-tiana',
      'fening-tiana-lawian',
      'miguel-tiana',
      'lita-tiana-tubong'
    ]::text[])
    and public.family_social_profile_is_active(public.family_social_current_slug())
    and (
      profile.auth_user_id is null
      or public.family_social_profile_is_active(profile.slug)
    )
    and (
      relation.related_slug is null
      or exists (
        select 1
        from public.family_profiles related
        where related.slug = relation.related_slug
          and related.role = 'member'
          and related.account_status = 'active'
          and related.family_root_slug = profile.family_root_slug
          and (
            related.auth_user_id is null
            or public.family_social_profile_is_active(related.slug)
          )
      )
    )
  order by relation.profile_slug, relation.relation_type, relation.related_name;
$$;

create or replace function public.family_social_is_conversation_member(target_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.family_social_profile_is_active(public.family_social_current_slug())
    and public.family_social_current_root_slug() = any (array[
      'atam-david',
      'enang-tiana-lasib',
      'lamfana-tiana-tok',
      'gusting-tiana',
      'gumising-tiana',
      'fening-tiana-lawian',
      'miguel-tiana',
      'lita-tiana-tubong'
    ]::text[])
    and exists (
      select 1
      from public.family_conversation_members member
      where member.conversation_id = target_conversation_id
        and member.profile_slug = public.family_social_current_slug()
    )
    and exists (
      select 1
      from public.family_conversations conversation
      where conversation.id = target_conversation_id
        and public.family_social_profile_is_active(conversation.created_by)
    );
$$;

create or replace function public.family_social_can_access_realtime_topic(target_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  current_slug text := public.family_social_current_slug();
  current_root text := public.family_social_current_root_slug();
  topic_id uuid;
begin
  if current_slug is null
    or current_root is null
    or not public.family_social_profile_is_active(current_slug)
    or current_root <> all (array[
      'atam-david',
      'enang-tiana-lasib',
      'lamfana-tiana-tok',
      'gusting-tiana',
      'gumising-tiana',
      'fening-tiana-lawian',
      'miguel-tiana',
      'lita-tiana-tubong'
    ]::text[]) then
    return false;
  end if;

  if target_topic = 'family-presence' then
    return true;
  end if;

  if target_topic ~ '^family-call:[0-9a-f-]{36}$' then
    topic_id := substring(target_topic from 13)::uuid;
    return exists (
      select 1
      from public.family_video_calls call
      where call.id = topic_id
        and call.status in ('ringing', 'accepted', 'active')
        and current_slug in (call.caller_profile_slug, call.callee_profile_slug)
        and public.family_social_is_conversation_member(call.conversation_id)
        and public.family_social_profile_is_active(call.caller_profile_slug)
        and public.family_social_profile_is_active(call.callee_profile_slug)
    );
  end if;

  if target_topic ~ '^family-live:[0-9a-f-]{36}$' then
    topic_id := substring(target_topic from 13)::uuid;
    return exists (
      select 1
      from public.family_live_sessions live
      where live.id = topic_id
        and live.status = 'live'
        and public.family_social_profile_is_active(live.profile_slug)
    );
  end if;

  return false;
end;
$$;

drop policy if exists "Family members read shared realtime topics" on realtime.messages;
create policy "Family members read shared realtime topics"
on realtime.messages for select to authenticated
using (
  realtime.messages.extension in ('broadcast', 'presence')
  and public.family_social_can_access_realtime_topic((select realtime.topic()))
);

drop policy if exists "Family members send shared realtime messages" on realtime.messages;
create policy "Family members send shared realtime messages"
on realtime.messages for insert to authenticated
with check (
  realtime.messages.extension in ('broadcast', 'presence')
  and public.family_social_can_access_realtime_topic((select realtime.topic()))
);

revoke all on function public.family_social_branch_profiles() from public, anon;
revoke all on function public.family_social_branch_tree() from public, anon;
revoke all on function public.family_social_branch_relationships() from public, anon;
revoke all on function public.family_social_profile_is_active(text) from public, anon;
revoke all on function public.family_social_is_conversation_member(uuid) from public, anon;
revoke all on function public.family_social_can_access_realtime_topic(text) from public, anon;
grant execute on function public.family_social_branch_profiles() to authenticated;
grant execute on function public.family_social_branch_tree() to authenticated;
grant execute on function public.family_social_branch_relationships() to authenticated;
grant execute on function public.family_social_profile_is_active(text) to authenticated;
grant execute on function public.family_social_is_conversation_member(uuid) to authenticated;
grant execute on function public.family_social_can_access_realtime_topic(text) to authenticated;

notify pgrst, 'reload schema';
