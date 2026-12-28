create or replace function public.family_social_current_slug()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select profile.slug
  from public.family_profiles profile
  where profile.auth_user_id = auth.uid()
    and profile.role = 'member'
    and profile.account_status = 'active'
    and public.has_family_account_access()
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
      and not exists (
        select 1
        from public.family_account_invites invite
        where invite.profile_slug = profile.slug
          and (invite.status <> 'approved' or invite.must_change_password)
      )
  );
$$;

create table if not exists public.family_posts (
  id uuid primary key default gen_random_uuid(),
  profile_slug text not null unique references public.family_profiles(slug) on delete cascade,
  body text not null default '',
  media_path text,
  media_type text check (media_type in ('image', 'video')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint family_posts_content_check check (
    char_length(body) <= 2000
    and (char_length(btrim(body)) > 0 or media_path is not null)
  ),
  constraint family_posts_media_check check (
    (media_path is null and media_type is null)
    or (
      media_path is not null
      and media_type is not null
      and split_part(media_path, '/', 1) = profile_slug
    )
  )
);

create table if not exists public.family_stories (
  profile_slug text primary key references public.family_profiles(slug) on delete cascade,
  body text not null default '',
  media_path text,
  media_type text check (media_type in ('image', 'video', 'audio')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  constraint family_stories_content_check check (
    char_length(body) <= 300
    and (char_length(btrim(body)) > 0 or media_path is not null)
  ),
  constraint family_stories_media_check check (
    (media_path is null and media_type is null)
    or (
      media_path is not null
      and media_type is not null
      and split_part(media_path, '/', 1) = profile_slug
    )
  )
);

create table if not exists public.family_post_reactions (
  post_id uuid not null references public.family_posts(id) on delete cascade,
  profile_slug text not null references public.family_profiles(slug) on delete cascade,
  reaction_type text not null default 'like'
    check (reaction_type in ('like', 'love', 'care', 'haha', 'wow', 'sad', 'angry')),
  created_at timestamptz not null default now(),
  primary key (post_id, profile_slug)
);

alter table public.family_post_reactions
  add column if not exists reaction_type text not null default 'like';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'family_post_reactions_reaction_type_check'
      and conrelid = 'public.family_post_reactions'::regclass
  ) then
    alter table public.family_post_reactions
      add constraint family_post_reactions_reaction_type_check
      check (reaction_type in ('like', 'love', 'care', 'haha', 'wow', 'sad', 'angry'));
  end if;
end;
$$;

create table if not exists public.family_post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.family_posts(id) on delete cascade,
  profile_slug text not null references public.family_profiles(slug) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists family_post_comments_post_created_idx
  on public.family_post_comments (post_id, created_at desc);

create table if not exists public.family_notes (
  profile_slug text primary key references public.family_profiles(slug) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 300),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);

create table if not exists public.family_conversation_reads (
  conversation_id uuid not null references public.family_conversations(id) on delete cascade,
  profile_slug text not null references public.family_profiles(slug) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, profile_slug)
);

do $$
begin
  alter table public.family_stories
    drop constraint if exists family_stories_media_type_check;
  alter table public.family_stories
    add constraint family_stories_media_type_check
    check (media_type in ('image', 'video', 'audio'));
exception
  when undefined_table then
    null;
end;
$$;

alter table public.family_notes
  add column if not exists expires_at timestamptz not null default (now() + interval '24 hours');

create index if not exists family_notes_expiry_idx
  on public.family_notes (expires_at);

create table if not exists public.family_conversations (
  id uuid primary key default gen_random_uuid(),
  created_by text not null references public.family_profiles(slug) on delete cascade,
  title text,
  is_group boolean not null default false,
  created_at timestamptz not null default now(),
  constraint family_conversations_title_check check (
    (is_group and char_length(btrim(coalesce(title, ''))) between 1 and 80)
    or (not is_group and title is null)
  )
);

create table if not exists public.family_conversation_members (
  conversation_id uuid not null references public.family_conversations(id) on delete cascade,
  profile_slug text not null references public.family_profiles(slug) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, profile_slug)
);

create table if not exists public.family_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.family_conversations(id) on delete cascade,
  sender_profile_slug text not null references public.family_profiles(slug) on delete cascade,
  body text not null,
  media_path text,
  media_type text check (media_type in ('image', 'video', 'audio', 'file', 'location')),
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  constraint family_messages_body_check check (
    char_length(btrim(body)) between 1 and 2000
    or media_path is not null
  )
);

alter table public.family_messages
  add column if not exists media_path text,
  add column if not exists media_type text;

do $$
begin
  alter table public.family_messages drop constraint if exists family_messages_body_check;
  alter table public.family_messages
    add constraint family_messages_body_check
    check (
      (char_length(btrim(body)) between 1 and 2000)
      or media_path is not null
    );
  if not exists (
    select 1
    from pg_constraint
    where conname = 'family_messages_media_type_check'
      and conrelid = 'public.family_messages'::regclass
  ) then
    alter table public.family_messages
      add constraint family_messages_media_type_check
      check (media_type in ('image', 'video', 'audio', 'file', 'location'));
  end if;
end;
$$;

create table if not exists public.family_video_calls (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.family_conversations(id) on delete cascade,
  caller_profile_slug text not null references public.family_profiles(slug) on delete cascade,
  callee_profile_slug text not null references public.family_profiles(slug) on delete cascade,
  status text not null default 'ringing'
    check (status in ('ringing', 'accepted', 'active', 'ended')),
  call_type text not null default 'video' check (call_type in ('voice', 'video')),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  ended_at timestamptz,
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  constraint family_video_calls_distinct_members check (caller_profile_slug <> callee_profile_slug)
);

alter table public.family_video_calls
  add column if not exists started_at timestamptz,
  add column if not exists duration_seconds integer not null default 0,
  add column if not exists call_type text not null default 'video';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'family_video_calls_call_type_check'
      and conrelid = 'public.family_video_calls'::regclass
  ) then
    alter table public.family_video_calls
      add constraint family_video_calls_call_type_check
      check (call_type in ('voice', 'video'));
  end if;
end;
$$;

do $$
begin
  if exists (
    select 1
    from pg_constraint
    where conname = 'family_video_calls_conversation_id_key'
      and conrelid = 'public.family_video_calls'::regclass
  ) then
    alter table public.family_video_calls
      drop constraint family_video_calls_conversation_id_key;
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'family_video_calls_duration_seconds_check'
      and conrelid = 'public.family_video_calls'::regclass
  ) then
    alter table public.family_video_calls
      add constraint family_video_calls_duration_seconds_check
      check (duration_seconds >= 0);
  end if;
end;
$$;

create table if not exists public.family_live_sessions (
  id uuid primary key default gen_random_uuid(),
  profile_slug text not null unique references public.family_profiles(slug) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  status text not null default 'live' check (status in ('live', 'ended')),
  created_at timestamptz not null default now(),
  ended_at timestamptz
);

create or replace function public.family_social_is_conversation_member(target_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.family_social_current_slug() is not null
    and exists (
      select 1
      from public.family_conversation_members member
      where member.conversation_id = target_conversation_id
        and member.profile_slug = public.family_social_current_slug()
    );
$$;

create or replace function public.family_social_is_conversation_creator(target_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.family_conversations conversation
    where conversation.id = target_conversation_id
      and conversation.created_by = public.family_social_current_slug()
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
  topic_id uuid;
begin
  if current_slug is null then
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
    );
  end if;

  if target_topic ~ '^family-live:[0-9a-f-]{36}$' then
    topic_id := substring(target_topic from 13)::uuid;
    return exists (
      select 1
      from public.family_live_sessions live
      where live.id = topic_id
        and live.status = 'live'
    );
  end if;

  return false;
end;
$$;

create index if not exists family_posts_created_at_idx
  on public.family_posts (created_at desc);
create index if not exists family_stories_expiry_idx
  on public.family_stories (expires_at);
create index if not exists family_conversation_members_profile_idx
  on public.family_conversation_members (profile_slug, joined_at desc);
create index if not exists family_messages_conversation_created_idx
  on public.family_messages (conversation_id, created_at desc);
create index if not exists family_video_calls_callee_status_idx
  on public.family_video_calls (callee_profile_slug, status, created_at desc);
create index if not exists family_live_sessions_status_created_idx
  on public.family_live_sessions (status, created_at desc);

alter table public.family_posts enable row level security;
alter table public.family_stories enable row level security;
alter table public.family_notes enable row level security;
alter table public.family_conversation_reads enable row level security;
alter table public.family_post_reactions enable row level security;
alter table public.family_post_comments enable row level security;
alter table public.family_conversations enable row level security;
alter table public.family_conversation_members enable row level security;
alter table public.family_messages enable row level security;
alter table public.family_video_calls enable row level security;
alter table public.family_live_sessions enable row level security;

revoke all on table
  public.family_posts,
  public.family_stories,
  public.family_notes,
  public.family_conversation_reads,
  public.family_post_reactions,
  public.family_post_comments,
  public.family_conversations,
  public.family_conversation_members,
  public.family_messages,
  public.family_video_calls,
  public.family_live_sessions
from public, anon, authenticated;

grant select, insert, update, delete on table public.family_posts to authenticated;
grant select, insert, update, delete on table public.family_stories to authenticated;
grant select, insert, update, delete on table public.family_notes to authenticated;
grant select, insert, update, delete on table public.family_conversation_reads to authenticated;
grant select, insert, update, delete on table public.family_post_reactions to authenticated;
grant select, insert, update, delete on table public.family_post_comments to authenticated;
grant select, insert, update, delete on table public.family_conversations to authenticated;
grant select, insert, delete on table public.family_conversation_members to authenticated;
grant select, insert, update, delete on table public.family_messages to authenticated;
grant select, insert, update, delete on table public.family_video_calls to authenticated;
grant select, insert, update, delete on table public.family_live_sessions to authenticated;
revoke update on table public.family_video_calls from authenticated;
grant update (status, call_type, started_at, ended_at, duration_seconds) on table public.family_video_calls to authenticated;

drop policy if exists "Family members read family posts" on public.family_posts;
create policy "Family members read family posts"
on public.family_posts for select to authenticated
using (
  public.family_social_current_slug() is not null
  and public.family_social_profile_is_active(profile_slug)
);

drop policy if exists "Members create one family post" on public.family_posts;
create policy "Members create one family post"
on public.family_posts for insert to authenticated
with check (
  profile_slug = public.family_social_current_slug()
  and public.family_social_profile_is_active(profile_slug)
);

drop policy if exists "Members edit own family post" on public.family_posts;
create policy "Members edit own family post"
on public.family_posts for update to authenticated
using (profile_slug = public.family_social_current_slug())
with check (profile_slug = public.family_social_current_slug());

drop policy if exists "Members delete own family post" on public.family_posts;
create policy "Members delete own family post"
on public.family_posts for delete to authenticated
using (profile_slug = public.family_social_current_slug());

drop policy if exists "Family members read current stories" on public.family_stories;
create policy "Family members read current stories"
on public.family_stories for select to authenticated
using (
  public.family_social_current_slug() is not null
  and public.family_social_profile_is_active(profile_slug)
  and (expires_at > now() or profile_slug = public.family_social_current_slug())
);

drop policy if exists "Members create own story" on public.family_stories;
create policy "Members create own story"
on public.family_stories for insert to authenticated
with check (
  profile_slug = public.family_social_current_slug()
  and public.family_social_profile_is_active(profile_slug)
  and expires_at > now()
  and expires_at <= now() + interval '24 hours'
);

drop policy if exists "Members replace expired story" on public.family_stories;
create policy "Members replace expired story"
on public.family_stories for update to authenticated
using (
  profile_slug = public.family_social_current_slug()
  and expires_at <= now()
)
with check (
  profile_slug = public.family_social_current_slug()
  and expires_at > now()
  and expires_at <= now() + interval '24 hours'
);

drop policy if exists "Members delete own story" on public.family_stories;
create policy "Members delete own story"
on public.family_stories for delete to authenticated
using (profile_slug = public.family_social_current_slug());

drop policy if exists "Family members read current notes" on public.family_notes;
create policy "Family members read current notes"
on public.family_notes for select to authenticated
using (
  public.family_social_current_slug() is not null
  and expires_at > now()
);

drop policy if exists "Members create own note" on public.family_notes;
create policy "Members create own note"
on public.family_notes for insert to authenticated
with check (
  profile_slug = public.family_social_current_slug()
  and public.family_social_profile_is_active(profile_slug)
);

drop policy if exists "Members update own note" on public.family_notes;
create policy "Members update own note"
on public.family_notes for update to authenticated
using (profile_slug = public.family_social_current_slug())
with check (
  profile_slug = public.family_social_current_slug()
  and expires_at > now()
);

drop policy if exists "Members delete own note" on public.family_notes;
create policy "Members delete own note"
on public.family_notes for delete to authenticated
using (profile_slug = public.family_social_current_slug());

drop policy if exists "Members read their conversation read receipts" on public.family_conversation_reads;
create policy "Members read their conversation read receipts"
on public.family_conversation_reads for select to authenticated
using (
  profile_slug = public.family_social_current_slug()
  or public.family_social_is_conversation_member(conversation_id)
);

drop policy if exists "Members update their conversation read receipts" on public.family_conversation_reads;
create policy "Members update their conversation read receipts"
on public.family_conversation_reads for insert to authenticated
with check (
  profile_slug = public.family_social_current_slug()
  and public.family_social_is_conversation_member(conversation_id)
);

drop policy if exists "Members change their conversation read receipts" on public.family_conversation_reads;
create policy "Members change their conversation read receipts"
on public.family_conversation_reads for update to authenticated
using (
  profile_slug = public.family_social_current_slug()
  and public.family_social_is_conversation_member(conversation_id)
)
with check (
  profile_slug = public.family_social_current_slug()
  and public.family_social_is_conversation_member(conversation_id)
);

drop policy if exists "Family members read post reactions" on public.family_post_reactions;
create policy "Family members read post reactions"
on public.family_post_reactions for select to authenticated
using (public.family_social_current_slug() is not null);

drop policy if exists "Members react to family posts" on public.family_post_reactions;
create policy "Members react to family posts"
on public.family_post_reactions for insert to authenticated
with check (
  profile_slug = public.family_social_current_slug()
  and public.family_social_profile_is_active(profile_slug)
);

drop policy if exists "Members remove own post reaction" on public.family_post_reactions;
create policy "Members remove own post reaction"
on public.family_post_reactions for delete to authenticated
using (profile_slug = public.family_social_current_slug());

drop policy if exists "Family members read post comments" on public.family_post_comments;
create policy "Family members read post comments"
on public.family_post_comments for select to authenticated
using (
  public.family_social_current_slug() is not null
  and exists (
    select 1
    from public.family_posts post
    where post.id = family_post_comments.post_id
  )
);

drop policy if exists "Members comment on family posts" on public.family_post_comments;
create policy "Members comment on family posts"
on public.family_post_comments for insert to authenticated
with check (
  profile_slug = public.family_social_current_slug()
  and public.family_social_profile_is_active(profile_slug)
);

drop policy if exists "Members edit own post comments" on public.family_post_comments;
create policy "Members edit own post comments"
on public.family_post_comments for update to authenticated
using (profile_slug = public.family_social_current_slug())
with check (profile_slug = public.family_social_current_slug());

drop policy if exists "Members delete own post comments" on public.family_post_comments;
create policy "Members delete own post comments"
on public.family_post_comments for delete to authenticated
using (profile_slug = public.family_social_current_slug());

drop policy if exists "Members read their conversations" on public.family_conversations;
create policy "Members read their conversations"
on public.family_conversations for select to authenticated
using (public.family_social_is_conversation_member(id));

drop policy if exists "Members create conversations" on public.family_conversations;
create policy "Members create conversations"
on public.family_conversations for insert to authenticated
with check (
  created_by = public.family_social_current_slug()
  and public.family_social_profile_is_active(created_by)
);

drop policy if exists "Conversation creators edit groups" on public.family_conversations;
create policy "Conversation creators edit groups"
on public.family_conversations for update to authenticated
using (created_by = public.family_social_current_slug())
with check (created_by = public.family_social_current_slug());

drop policy if exists "Conversation creators delete conversations" on public.family_conversations;
create policy "Conversation creators delete conversations"
on public.family_conversations for delete to authenticated
using (created_by = public.family_social_current_slug());

drop policy if exists "Members read conversation membership" on public.family_conversation_members;
create policy "Members read conversation membership"
on public.family_conversation_members for select to authenticated
using (public.family_social_is_conversation_member(conversation_id));

drop policy if exists "Creators add active family members" on public.family_conversation_members;
create policy "Creators add active family members"
on public.family_conversation_members for insert to authenticated
with check (
  public.family_social_is_conversation_creator(conversation_id)
  and (
    profile_slug = public.family_social_current_slug()
    or public.family_social_profile_is_active(profile_slug)
  )
);

drop policy if exists "Members or creators remove conversation members" on public.family_conversation_members;
create policy "Members or creators remove conversation members"
on public.family_conversation_members for delete to authenticated
using (
  profile_slug = public.family_social_current_slug()
  or exists (
    select 1
    from public.family_conversations conversation
    where conversation.id = conversation_id
      and conversation.created_by = public.family_social_current_slug()
  )
);

drop policy if exists "Members read conversation messages" on public.family_messages;
create policy "Members read conversation messages"
on public.family_messages for select to authenticated
using (public.family_social_is_conversation_member(conversation_id));

drop policy if exists "Members send conversation messages" on public.family_messages;
create policy "Members send conversation messages"
on public.family_messages for insert to authenticated
with check (
  sender_profile_slug = public.family_social_current_slug()
  and public.family_social_profile_is_active(sender_profile_slug)
  and public.family_social_is_conversation_member(conversation_id)
);

drop policy if exists "Members edit own messages" on public.family_messages;
create policy "Members edit own messages"
on public.family_messages for update to authenticated
using (
  sender_profile_slug = public.family_social_current_slug()
  and public.family_social_is_conversation_member(conversation_id)
)
with check (
  sender_profile_slug = public.family_social_current_slug()
  and public.family_social_is_conversation_member(conversation_id)
);

drop policy if exists "Members delete own messages" on public.family_messages;
create policy "Members delete own messages"
on public.family_messages for delete to authenticated
using (
  sender_profile_slug = public.family_social_current_slug()
  and public.family_social_is_conversation_member(conversation_id)
);

drop policy if exists "Call participants read calls" on public.family_video_calls;
create policy "Call participants read calls"
on public.family_video_calls for select to authenticated
using (
  public.family_social_current_slug() in (caller_profile_slug, callee_profile_slug)
);

drop policy if exists "Conversation members start video calls" on public.family_video_calls;
create policy "Conversation members start video calls"
on public.family_video_calls for insert to authenticated
with check (
  caller_profile_slug = public.family_social_current_slug()
  and public.family_social_is_conversation_member(conversation_id)
  and public.family_social_profile_is_active(callee_profile_slug)
  and exists (
    select 1 from public.family_conversation_members member
    where member.conversation_id = conversation_id
      and member.profile_slug = callee_profile_slug
  )
);

drop policy if exists "Call participants update call status" on public.family_video_calls;
create policy "Call participants update call status"
on public.family_video_calls for update to authenticated
using (
  public.family_social_current_slug() in (caller_profile_slug, callee_profile_slug)
)
with check (
  public.family_social_current_slug() in (caller_profile_slug, callee_profile_slug)
);

drop policy if exists "Call participants delete ended calls" on public.family_video_calls;
create policy "Call participants delete ended calls"
on public.family_video_calls for delete to authenticated
using (
  status = 'ended'
  and public.family_social_current_slug() in (caller_profile_slug, callee_profile_slug)
);

drop policy if exists "Family members view live sessions" on public.family_live_sessions;
create policy "Family members view live sessions"
on public.family_live_sessions for select to authenticated
using (
  profile_slug = public.family_social_current_slug()
  or (
    status = 'live'
    and public.family_social_current_slug() is not null
    and public.family_social_profile_is_active(profile_slug)
  )
);

drop policy if exists "Members start one live session" on public.family_live_sessions;
create policy "Members start one live session"
on public.family_live_sessions for insert to authenticated
with check (
  profile_slug = public.family_social_current_slug()
  and public.family_social_profile_is_active(profile_slug)
  and status = 'live'
);

drop policy if exists "Members end own live session" on public.family_live_sessions;
create policy "Members end own live session"
on public.family_live_sessions for update to authenticated
using (profile_slug = public.family_social_current_slug())
with check (
  profile_slug = public.family_social_current_slug()
  and status in ('live', 'ended')
);

drop policy if exists "Members delete ended live session" on public.family_live_sessions;
create policy "Members delete ended live session"
on public.family_live_sessions for delete to authenticated
using (
  profile_slug = public.family_social_current_slug()
  and status = 'ended'
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'family-social-media',
  'family-social-media',
  false,
  15728640,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'video/mp4',
    'video/webm',
    'audio/mpeg',
    'audio/webm',
    'audio/ogg',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/zip',
    'text/plain'
  ]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Family members read family social media" on storage.objects;
create policy "Family members read family social media"
on storage.objects for select to authenticated
using (
  bucket_id = 'family-social-media'
  and public.family_social_current_slug() is not null
);

drop policy if exists "Members upload own family social media" on storage.objects;
create policy "Members upload own family social media"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'family-social-media'
  and (storage.foldername(name))[1] = public.family_social_current_slug()
);

drop policy if exists "Members update own family social media" on storage.objects;
create policy "Members update own family social media"
on storage.objects for update to authenticated
using (
  bucket_id = 'family-social-media'
  and (storage.foldername(name))[1] = public.family_social_current_slug()
)
with check (
  bucket_id = 'family-social-media'
  and (storage.foldername(name))[1] = public.family_social_current_slug()
);

drop policy if exists "Members delete own family social media" on storage.objects;
create policy "Members delete own family social media"
on storage.objects for delete to authenticated
using (
  bucket_id = 'family-social-media'
  and (storage.foldername(name))[1] = public.family_social_current_slug()
);

revoke all on function public.family_social_current_slug() from public, anon;
revoke all on function public.family_social_profile_is_active(text) from public, anon;
revoke all on function public.family_social_is_conversation_member(uuid) from public, anon;
revoke all on function public.family_social_is_conversation_creator(uuid) from public, anon;
revoke all on function public.family_social_can_access_realtime_topic(text) from public, anon;
grant execute on function public.family_social_current_slug() to authenticated;
grant execute on function public.family_social_profile_is_active(text) to authenticated;
grant execute on function public.family_social_is_conversation_member(uuid) to authenticated;
grant execute on function public.family_social_is_conversation_creator(uuid) to authenticated;
grant execute on function public.family_social_can_access_realtime_topic(text) to authenticated;

notify pgrst, 'reload schema';
