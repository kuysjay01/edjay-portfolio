create table if not exists public.family_friendships (
  profile_a_slug text not null references public.family_profiles(slug) on delete cascade,
  profile_b_slug text not null references public.family_profiles(slug) on delete cascade,
  requested_by_slug text not null references public.family_profiles(slug) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (profile_a_slug, profile_b_slug),
  constraint family_friendships_order_check check (profile_a_slug < profile_b_slug),
  constraint family_friendships_requester_check
    check (requested_by_slug in (profile_a_slug, profile_b_slug))
);

create index if not exists family_friendships_profile_a_status_idx
  on public.family_friendships (profile_a_slug, status);
create index if not exists family_friendships_profile_b_status_idx
  on public.family_friendships (profile_b_slug, status);

alter table public.family_friendships enable row level security;
revoke all on table public.family_friendships from public, anon, authenticated;
grant select, insert, delete on table public.family_friendships to authenticated;
grant update (status) on table public.family_friendships to authenticated;

drop policy if exists "Family members read their friendships" on public.family_friendships;
create policy "Family members read their friendships"
on public.family_friendships for select to authenticated
using (
  public.family_social_profile_is_active(public.family_social_current_slug())
  and public.family_social_current_slug() in (profile_a_slug, profile_b_slug)
  and public.family_social_profile_is_active(
    case
      when profile_a_slug = public.family_social_current_slug() then profile_b_slug
      else profile_a_slug
    end
  )
);

drop policy if exists "Members send family friend requests" on public.family_friendships;
create policy "Members send family friend requests"
on public.family_friendships for insert to authenticated
with check (
  status = 'pending'
  and requested_by_slug = public.family_social_current_slug()
  and requested_by_slug in (profile_a_slug, profile_b_slug)
  and public.family_social_profile_is_active(requested_by_slug)
  and public.family_social_profile_is_active(
    case
      when profile_a_slug = requested_by_slug then profile_b_slug
      else profile_a_slug
    end
  )
);

drop policy if exists "Recipients accept family friend requests" on public.family_friendships;
create policy "Recipients accept family friend requests"
on public.family_friendships for update to authenticated
using (
  status = 'pending'
  and public.family_social_current_slug() in (profile_a_slug, profile_b_slug)
  and requested_by_slug <> public.family_social_current_slug()
  and public.family_social_profile_is_active(public.family_social_current_slug())
)
with check (
  status = 'accepted'
  and public.family_social_current_slug() in (profile_a_slug, profile_b_slug)
  and requested_by_slug <> public.family_social_current_slug()
  and public.family_social_profile_is_active(public.family_social_current_slug())
);

drop policy if exists "Family members remove friendships or requests" on public.family_friendships;
create policy "Family members remove friendships or requests"
on public.family_friendships for delete to authenticated
using (
  public.family_social_current_slug() in (profile_a_slug, profile_b_slug)
  and public.family_social_profile_is_active(public.family_social_current_slug())
);

create or replace function public.family_social_are_friends(target_slug text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.family_social_profile_is_active(public.family_social_current_slug())
    and public.family_social_profile_is_active(target_slug)
    and exists (
      select 1
      from public.family_friendships friendship
      where friendship.status = 'accepted'
        and (
          (friendship.profile_a_slug = public.family_social_current_slug()
            and friendship.profile_b_slug = target_slug)
          or
          (friendship.profile_b_slug = public.family_social_current_slug()
            and friendship.profile_a_slug = target_slug)
        )
    );
$$;

create or replace function public.family_social_can_view_posts(target_slug text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.family_social_profile_is_active(public.family_social_current_slug())
    and public.family_social_profile_is_active(target_slug)
    and (
      target_slug = public.family_social_current_slug()
      or public.family_social_are_friends(target_slug)
    );
$$;

drop policy if exists "Family members read family posts" on public.family_posts;
create policy "Family members read family posts"
on public.family_posts for select to authenticated
using (public.family_social_can_view_posts(profile_slug));

drop policy if exists "Family members read post reactions" on public.family_post_reactions;
create policy "Family members read post reactions"
on public.family_post_reactions for select to authenticated
using (
  public.family_social_profile_is_active(profile_slug)
  and exists (
    select 1
    from public.family_posts post
    where post.id = family_post_reactions.post_id
      and public.family_social_can_view_posts(post.profile_slug)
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
      and public.family_social_can_view_posts(post.profile_slug)
  )
);

drop policy if exists "Members remove own post reaction" on public.family_post_reactions;
create policy "Members remove own post reaction"
on public.family_post_reactions for delete to authenticated
using (
  profile_slug = public.family_social_current_slug()
  and public.family_social_profile_is_active(profile_slug)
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
      and public.family_social_can_view_posts(post.profile_slug)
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
      and public.family_social_can_view_posts(post.profile_slug)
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
      and public.family_social_can_view_posts(post.profile_slug)
  )
)
with check (
  profile_slug = public.family_social_current_slug()
  and public.family_social_profile_is_active(profile_slug)
  and exists (
    select 1
    from public.family_posts post
    where post.id = family_post_comments.post_id
      and public.family_social_can_view_posts(post.profile_slug)
  )
);

drop policy if exists "Members delete own post comments" on public.family_post_comments;
create policy "Members delete own post comments"
on public.family_post_comments for delete to authenticated
using (
  profile_slug = public.family_social_current_slug()
  and public.family_social_profile_is_active(profile_slug)
);

drop policy if exists "Family members read family social media" on storage.objects;
create policy "Family members read family social media"
on storage.objects for select to authenticated
using (
  bucket_id = 'family-social-media'
  and case
    when split_part(name, '/', 2) like 'post-%'
      then public.family_social_can_view_posts((storage.foldername(name))[1])
    else public.family_social_profile_is_active((storage.foldername(name))[1])
  end
);

revoke all on function public.family_social_are_friends(text) from public, anon;
revoke all on function public.family_social_can_view_posts(text) from public, anon;
grant execute on function public.family_social_are_friends(text) to authenticated;
grant execute on function public.family_social_can_view_posts(text) to authenticated;

notify pgrst, 'reload schema';
