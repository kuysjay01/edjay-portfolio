alter table public.family_profiles
  add column if not exists family_root_slug text
    references public.family_profiles(slug) on delete set null;

create index if not exists family_profiles_family_root_slug_idx
  on public.family_profiles (family_root_slug);

grant insert on table public.family_profile_relations to service_role;

insert into public.family_profiles (slug, full_name, role)
values
  ('atam-david', 'Atam David', 'member'),
  ('enang-tiana-lasib', 'Enang Tiana Lasib', 'member'),
  ('lamfana-tiana-tok', 'Lamfana Tiana Tok', 'member'),
  ('gusting-tiana', 'Gusting Tiana', 'member'),
  ('gumising-tiana', 'Gumising Tiana', 'member'),
  ('fening-tiana-lawian', 'Fening Tiana Lawian', 'member'),
  ('miguel-tiana', 'Miguel Tiana', 'member'),
  ('lita-tiana-tubong', 'Lita Tiana Tubong', 'member')
on conflict (slug) do nothing;

insert into public.family_profiles (slug, full_name, role)
values
  ('randy', 'Randy Tiana', 'member'),
  ('angelie', 'Angelie Galaw Tiana', 'member')
on conflict (slug) do nothing;

do $$
begin
  if exists (
    select 1
    from (values
      ('atam-david', 'Atam David'),
      ('enang-tiana-lasib', 'Enang Tiana Lasib'),
      ('lamfana-tiana-tok', 'Lamfana Tiana Tok'),
      ('gusting-tiana', 'Gusting Tiana'),
      ('gumising-tiana', 'Gumising Tiana'),
      ('fening-tiana-lawian', 'Fening Tiana Lawian'),
      ('miguel-tiana', 'Miguel Tiana'),
      ('lita-tiana-tubong', 'Lita Tiana Tubong'),
      ('randy', 'Randy Tiana'),
      ('angelie', 'Angelie Galaw Tiana')
    ) as expected(slug, full_name)
    left join public.family_profiles profile on profile.slug = expected.slug
    where profile.slug is null
      or lower(btrim(profile.full_name)) <> lower(btrim(expected.full_name))
      or profile.role <> 'member'
  ) then
    raise exception 'A family root or Miguel branch profile slug is already assigned to a different profile.';
  end if;

  if exists (
    select 1
    from public.family_profiles
    where slug in (
      'atam-david',
      'enang-tiana-lasib',
      'lamfana-tiana-tok',
      'gusting-tiana',
      'gumising-tiana',
      'fening-tiana-lawian',
      'miguel-tiana',
      'lita-tiana-tubong'
    )
      and family_root_slug is not null
      and family_root_slug <> slug
  ) then
    raise exception 'A family head profile is already assigned to a different family branch.';
  end if;

  if exists (
    select 1
    from public.family_profiles
    where slug in ('randy', 'cherry', 'angelie', 'edjay', 'johnfry-galaw-tiana')
      and family_root_slug is not null
      and family_root_slug <> 'miguel-tiana'
  ) then
    raise exception 'A Miguel family member is already assigned to a different family branch.';
  end if;
end;
$$;

update public.family_profiles
set family_root_slug = slug
where slug in (
  'atam-david',
  'enang-tiana-lasib',
  'lamfana-tiana-tok',
  'gusting-tiana',
  'gumising-tiana',
  'fening-tiana-lawian',
  'miguel-tiana',
  'lita-tiana-tubong'
)
  and family_root_slug is null;

update public.family_profiles
set family_root_slug = 'miguel-tiana'
where slug in ('randy', 'cherry', 'angelie', 'edjay', 'johnfry-galaw-tiana')
  and family_root_slug is null;

update public.family_profiles as profile
set auth_user_id = auth_user.id
from auth.users as auth_user
where profile.slug in (
    'atam-david',
    'enang-tiana-lasib',
    'lamfana-tiana-tok',
    'gusting-tiana',
    'gumising-tiana',
    'fening-tiana-lawian',
    'miguel-tiana',
    'lita-tiana-tubong',
    'randy',
    'angelie'
  )
  and profile.auth_user_id is null
  and lower(auth_user.email) = lower(profile.slug || '.fanyawan-davi-fam@gmail.com')
  and not exists (
    select 1
    from public.family_profiles linked_profile
    where linked_profile.auth_user_id = auth_user.id
  );

insert into public.family_profile_relations (
  profile_slug,
  related_slug,
  related_name,
  relation_type
)
select 'miguel-tiana', child.slug, child.full_name, 'child'
from public.family_profiles child
where child.slug in ('randy', 'cherry', 'angelie', 'edjay', 'johnfry-galaw-tiana')
on conflict (profile_slug, relation_type, related_name)
do update set related_slug = excluded.related_slug;

insert into public.family_profile_relations (
  profile_slug,
  related_slug,
  related_name,
  relation_type
)
select child.slug, 'miguel-tiana', parent.full_name, 'parent'
from public.family_profiles child
cross join public.family_profiles parent
where child.slug in ('randy', 'cherry', 'angelie', 'edjay', 'johnfry-galaw-tiana')
  and parent.slug = 'miguel-tiana'
on conflict (profile_slug, relation_type, related_name)
do update set related_slug = excluded.related_slug;

create or replace function public.set_family_branch_from_relation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  profile_root text;
  related_root text;
  resolved_root text;
begin
  if new.related_slug is null then
    return new;
  end if;

  select family_root_slug
  into profile_root
  from public.family_profiles
  where slug = new.profile_slug;

  select family_root_slug
  into related_root
  from public.family_profiles
  where slug = new.related_slug;

  if profile_root is not null
    and related_root is not null
    and profile_root <> related_root then
    raise exception 'Family relationships cannot cross family branches.'
      using errcode = '23514';
  end if;

  resolved_root := coalesce(profile_root, related_root);
  if resolved_root is not null then
    update public.family_profiles
    set family_root_slug = resolved_root
    where slug in (new.profile_slug, new.related_slug)
      and family_root_slug is null;
  end if;

  return new;
end;
$$;

drop trigger if exists set_family_branch_from_relation on public.family_profile_relations;
create trigger set_family_branch_from_relation
before insert or update of related_slug on public.family_profile_relations
for each row execute function public.set_family_branch_from_relation();

revoke all on function public.set_family_branch_from_relation() from public, anon, authenticated;

create or replace function public.family_social_current_root_slug()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select profile.family_root_slug
  from public.family_profiles profile
  where profile.slug = public.family_social_current_slug()
    and profile.account_status = 'active'
    and profile.role = 'member'
  limit 1;
$$;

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
      and profile.family_root_slug = public.family_social_current_root_slug()
      and public.family_social_current_root_slug() is not null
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
    and profile.family_root_slug = public.family_social_current_root_slug()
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
    and profile.family_root_slug = public.family_social_current_root_slug()
    and public.family_social_current_root_slug() is not null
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
    and profile.family_root_slug = public.family_social_current_root_slug()
    and public.family_social_current_root_slug() is not null
    and (
      relation.related_slug is null
      or exists (
        select 1
        from public.family_profiles related
        where related.slug = relation.related_slug
          and related.family_root_slug = public.family_social_current_root_slug()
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
  select public.family_social_current_slug() is not null
    and public.family_social_current_root_slug() is not null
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
    )
    and not exists (
      select 1
      from public.family_conversation_members member
      join public.family_profiles profile on profile.slug = member.profile_slug
      where member.conversation_id = target_conversation_id
        and profile.family_root_slug is distinct from public.family_social_current_root_slug()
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
  if current_slug is null or current_root is null then
    return false;
  end if;

  if target_topic = 'family-presence:' || current_root then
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

drop policy if exists "Family members read current notes" on public.family_notes;
create policy "Family members read current notes"
on public.family_notes for select to authenticated
using (
  expires_at > now()
  and public.family_social_profile_is_active(profile_slug)
);

drop policy if exists "Family members read post reactions" on public.family_post_reactions;
create policy "Family members read post reactions"
on public.family_post_reactions for select to authenticated
using (
  public.family_social_profile_is_active(profile_slug)
  and exists (
    select 1
    from public.family_posts post
    where post.id = family_post_reactions.post_id
      and public.family_social_profile_is_active(post.profile_slug)
  )
);

drop policy if exists "Members react to family posts" on public.family_post_reactions;
create policy "Members react to family posts"
on public.family_post_reactions for insert to authenticated
with check (
  profile_slug = public.family_social_current_slug()
  and public.family_social_profile_is_active(profile_slug)
  and exists (
    select 1
    from public.family_posts post
    where post.id = family_post_reactions.post_id
      and public.family_social_profile_is_active(post.profile_slug)
  )
);

drop policy if exists "Members remove own post reaction" on public.family_post_reactions;
create policy "Members remove own post reaction"
on public.family_post_reactions for delete to authenticated
using (
  profile_slug = public.family_social_current_slug()
  and public.family_social_profile_is_active(profile_slug)
  and exists (
    select 1
    from public.family_posts post
    where post.id = family_post_reactions.post_id
      and public.family_social_profile_is_active(post.profile_slug)
  )
);

drop policy if exists "Family members read post comments" on public.family_post_comments;
create policy "Family members read post comments"
on public.family_post_comments for select to authenticated
using (
  public.family_social_profile_is_active(profile_slug)
  and exists (
    select 1
    from public.family_posts post
    where post.id = family_post_comments.post_id
      and public.family_social_profile_is_active(post.profile_slug)
  )
);

drop policy if exists "Members comment on family posts" on public.family_post_comments;
create policy "Members comment on family posts"
on public.family_post_comments for insert to authenticated
with check (
  profile_slug = public.family_social_current_slug()
  and public.family_social_profile_is_active(profile_slug)
  and exists (
    select 1
    from public.family_posts post
    where post.id = family_post_comments.post_id
      and public.family_social_profile_is_active(post.profile_slug)
  )
);

drop policy if exists "Members edit own post comments" on public.family_post_comments;
create policy "Members edit own post comments"
on public.family_post_comments for update to authenticated
using (
  profile_slug = public.family_social_current_slug()
  and public.family_social_profile_is_active(profile_slug)
  and exists (
    select 1
    from public.family_posts post
    where post.id = family_post_comments.post_id
      and public.family_social_profile_is_active(post.profile_slug)
  )
)
with check (
  profile_slug = public.family_social_current_slug()
  and public.family_social_profile_is_active(profile_slug)
  and exists (
    select 1
    from public.family_posts post
    where post.id = family_post_comments.post_id
      and public.family_social_profile_is_active(post.profile_slug)
  )
);

drop policy if exists "Members delete own post comments" on public.family_post_comments;
create policy "Members delete own post comments"
on public.family_post_comments for delete to authenticated
using (
  profile_slug = public.family_social_current_slug()
  and public.family_social_profile_is_active(profile_slug)
  and exists (
    select 1
    from public.family_posts post
    where post.id = family_post_comments.post_id
      and public.family_social_profile_is_active(post.profile_slug)
  )
);

drop policy if exists "Call participants read calls" on public.family_video_calls;
create policy "Call participants read calls"
on public.family_video_calls for select to authenticated
using (
  public.family_social_current_slug() in (caller_profile_slug, callee_profile_slug)
  and public.family_social_is_conversation_member(conversation_id)
);

drop policy if exists "Call participants update call status" on public.family_video_calls;
create policy "Call participants update call status"
on public.family_video_calls for update to authenticated
using (
  public.family_social_current_slug() in (caller_profile_slug, callee_profile_slug)
  and public.family_social_is_conversation_member(conversation_id)
)
with check (
  public.family_social_current_slug() in (caller_profile_slug, callee_profile_slug)
  and public.family_social_is_conversation_member(conversation_id)
);

drop policy if exists "Call participants delete ended calls" on public.family_video_calls;
create policy "Call participants delete ended calls"
on public.family_video_calls for delete to authenticated
using (
  status = 'ended'
  and public.family_social_current_slug() in (caller_profile_slug, callee_profile_slug)
  and public.family_social_is_conversation_member(conversation_id)
);

drop policy if exists "Family members read family social media" on storage.objects;
create policy "Family members read family social media"
on storage.objects for select to authenticated
using (
  bucket_id = 'family-social-media'
  and public.family_social_profile_is_active((storage.foldername(name))[1])
);

revoke all on function public.family_social_current_root_slug() from public, anon;
revoke all on function public.family_social_branch_profiles() from public, anon;
revoke all on function public.family_social_branch_tree() from public, anon;
revoke all on function public.family_social_branch_relationships() from public, anon;
revoke all on function public.family_social_profile_is_active(text) from public, anon;
revoke all on function public.family_social_is_conversation_member(uuid) from public, anon;
revoke all on function public.family_social_can_access_realtime_topic(text) from public, anon;
grant execute on function public.family_social_current_root_slug() to authenticated;
grant execute on function public.family_social_branch_profiles() to authenticated;
grant execute on function public.family_social_branch_tree() to authenticated;
grant execute on function public.family_social_branch_relationships() to authenticated;
grant execute on function public.family_social_profile_is_active(text) to authenticated;
grant execute on function public.family_social_is_conversation_member(uuid) to authenticated;
grant execute on function public.family_social_can_access_realtime_topic(text) to authenticated;

notify pgrst, 'reload schema';
