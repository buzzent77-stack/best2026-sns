begin;

create table best26.moderation_audit (
 id bigint generated always as identity primary key,
 actor_id uuid not null references best26.profiles(id),
 post_id uuid not null references best26.posts(id),
 action text not null check (action in ('hide','restore','dismiss')),
 occurred_at timestamptz not null default clock_timestamp()
);
revoke all on best26.moderation_audit from public, anon, authenticated, best26_app;

-- The caller supplies the UID validated by the server. Check the role in the DB.
create function best26.moderate_post(p_post uuid, p_actor uuid, p_action text)
returns boolean
language plpgsql security definer set search_path = pg_catalog, best26 as $$
declare
 current_status text;
 changed boolean;
begin
 perform 1 from best26.profiles where id=p_actor and role='admin' for share;
 if not found then raise insufficient_privilege using message='administrator role required'; end if;
 if p_action is null or p_action not in ('hide','restore','dismiss') then
  raise invalid_parameter_value using message='unknown moderation action';
 end if;
 select status into current_status from best26.posts where id=p_post for update;
 if not found or current_status='deleted' then
  raise no_data_found using message='active post required';
 end if;

 if p_action='dismiss' then
  update best26.reports set state='dismissed' where post_id=p_post and state='open';
  changed := found;
 elsif (p_action='hide' and current_status='published') or
       (p_action='restore' and current_status='hidden') then
  update best26.posts set status=case p_action when 'hide' then 'hidden' else 'published' end
   where id=p_post;
  changed := true;
 else
  changed := false;
 end if;
 if changed then
  insert into best26.moderation_audit(actor_id,post_id,action) values(p_actor,p_post,p_action);
 end if;
 return changed;
end $$;
revoke execute on function best26.moderate_post(uuid,uuid,text) from public, anon, authenticated;
grant execute on function best26.moderate_post(uuid,uuid,text) to best26_app;

commit;
