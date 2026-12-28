grant select, insert, update, delete
on table public.family_profiles
to service_role;

grant select, update
on table public.family_profile_relations
to service_role;

grant select, insert, update, delete
on table public.family_account_invites
to service_role;

grant insert
on table public.account_activity
to service_role;

grant usage, select
on sequence public.account_activity_id_seq
to service_role;
