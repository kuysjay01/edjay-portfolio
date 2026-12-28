create or replace function public.set_family_parent_assignment(
  child_slug text,
  parent_slug text,
  assign_parent boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  child_name text;
  parent_name text;
begin
  if not public.is_family_super_admin() then
    raise exception 'Only the Super Admin can manage parent assignments.'
      using errcode = '42501';
  end if;

  if child_slug is null
    or parent_slug is null
    or btrim(child_slug) = ''
    or btrim(parent_slug) = ''
    or child_slug = parent_slug
    or assign_parent is null then
    raise exception 'Choose different child and parent profiles.'
      using errcode = '22023';
  end if;

  select full_name
  into child_name
  from public.family_profiles
  where slug = child_slug
    and role = 'member';

  if not found then
    raise exception 'The selected child profile was not found.'
      using errcode = '22023';
  end if;

  select full_name
  into parent_name
  from public.family_profiles
  where slug = parent_slug
    and role = 'member';

  if not found then
    raise exception 'The selected parent profile was not found.'
      using errcode = '22023';
  end if;

  if assign_parent then
    insert into public.family_profile_relations (
      profile_slug,
      related_slug,
      related_name,
      relation_type
    ) values (
      child_slug,
      parent_slug,
      parent_name,
      'parent'
    )
    on conflict (profile_slug, relation_type, related_name)
    do update set related_slug = excluded.related_slug;

    insert into public.family_profile_relations (
      profile_slug,
      related_slug,
      related_name,
      relation_type
    ) values (
      parent_slug,
      child_slug,
      child_name,
      'child'
    )
    on conflict (profile_slug, relation_type, related_name)
    do update set related_slug = excluded.related_slug;
  else
    delete from public.family_profile_relations
    where profile_slug = child_slug
      and related_slug = parent_slug
      and relation_type = 'parent';

    delete from public.family_profile_relations
    where profile_slug = parent_slug
      and related_slug = child_slug
      and relation_type = 'child';
  end if;
end;
$$;

revoke all on function public.set_family_parent_assignment(text, text, boolean) from public, anon;
grant execute on function public.set_family_parent_assignment(text, text, boolean) to authenticated;
