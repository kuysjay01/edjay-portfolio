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
      'family_account_approved',
      'family_account_password_reset'
    )
  );

notify pgrst, 'reload schema';
