begin;
create role best26_app nologin;
create schema best26;
revoke all on schema best26 from public, anon, authenticated;
grant usage on schema best26 to best26_app;

create table best26.profiles (
 id uuid primary key references auth.users(id),
 nickname text check (char_length(btrim(nickname)) between 1 and 16 and nickname !~ '[[:cntrl:]]'),
 role text not null default 'member' check (role in ('member','editor','admin')),
 created_at timestamptz not null default now()
);
create table best26.topics (
 id uuid primary key default gen_random_uuid(),
 title text not null check (char_length(btrim(title)) between 1 and 30 and title !~ '[[:cntrl:]]'),
 normalized text not null unique check (length(btrim(normalized)) > 0),
 created_at timestamptz not null default now()
);
create table best26.ai_generations (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references best26.profiles(id),
 topic_id uuid not null references best26.topics(id),
 draft_id uuid not null, request_id uuid not null,
 attempt smallint not null check (attempt between 1 and 3),
 state text not null check (state in ('pending','completed','failed')),
 model text not null, answer text, usage_json jsonb, error_code text,
 created_at timestamptz not null default now(),
 unique(owner_id,request_id), unique(owner_id,draft_id,attempt), unique(id,topic_id),
 check ((state = 'completed') = (answer is not null)),
 check (answer is null or (char_length(btrim(answer)) between 1 and 80 and answer !~ '[[:cntrl:]]'))
);
create table best26.posts (
 id uuid primary key default gen_random_uuid(),
 author_id uuid not null references best26.profiles(id),
 topic_id uuid not null references best26.topics(id),
 generation_id uuid not null, parent_id uuid, request_id uuid not null,
 human_answer text not null check (char_length(btrim(human_answer)) between 1 and 80 and human_answer !~ '[[:cntrl:]]'),
 status text not null default 'published' check (status in ('published','hidden','deleted')),
 is_seed boolean not null default false,
 created_at timestamptz not null default now(),
 unique(author_id,request_id), unique(id,topic_id),
 foreign key(generation_id,topic_id) references best26.ai_generations(id,topic_id),
 foreign key(parent_id,topic_id) references best26.posts(id,topic_id)
);
create table best26.likes (
 post_id uuid references best26.posts(id), user_id uuid references best26.profiles(id),
 side text not null check (side in ('ai','human')),
 updated_at timestamptz not null default now(), primary key(post_id,user_id)
);
create table best26.reports (
 post_id uuid references best26.posts(id), reporter_id uuid references best26.profiles(id),
 reason text not null check (reason in ('privacy','abuse','spam','other')),
 state text not null default 'open' check (state in ('open','resolved','dismissed')),
 created_at timestamptz not null default now(), primary key(post_id,reporter_id)
);
create index feed_idx on best26.posts(created_at desc,id desc) where status='published';
create index topic_idx on best26.posts(topic_id,created_at desc,id desc) where status='published';
create index likes_user_idx on best26.likes(user_id,updated_at desc);
create index reports_open_idx on best26.reports(created_at) where state='open';

create function best26.check_generation_update() returns trigger
language plpgsql set search_path = pg_catalog, best26 as $$
begin
 if old.state <> 'pending' and new is distinct from old then
  raise check_violation using message='finished generation is immutable';
 end if;
 return new;
end $$;
create trigger preserve_finished_generation before update on best26.ai_generations
 for each row execute function best26.check_generation_update();

create function best26.check_post() returns trigger
language plpgsql security definer set search_path = pg_catalog, best26 as $$
declare inherited uuid; generation best26.ai_generations%rowtype;
begin
 if new.parent_id is not null then
  select generation_id into strict inherited from best26.posts
   where id=new.parent_id and topic_id=new.topic_id and status='published' for share;
 end if;
 select * into strict generation from best26.ai_generations
  where id=new.generation_id and topic_id=new.topic_id and state='completed' for share;
 if generation.owner_id <> new.author_id and new.generation_id is distinct from inherited then
  raise insufficient_privilege using message='generation owner mismatch';
 end if;
 if new.is_seed and not exists (
  select from best26.profiles where id=new.author_id and role in ('editor','admin')
 ) then raise insufficient_privilege using message='editor role required'; end if;
 return new;
end $$;
create trigger validate_new_post before insert on best26.posts
 for each row execute function best26.check_post();

-- The server supplies the verified session UID for both commands.
create function best26.set_like(p_post uuid,p_user uuid,p_side text) returns void
language plpgsql security definer set search_path = pg_catalog, best26 as $$
begin
 perform 1 from best26.posts where id=p_post and status='published' for update;
 if not found then raise no_data_found using message='published post required'; end if;
 if p_side is null then
  delete from best26.likes where post_id=p_post and user_id=p_user;
 else
  insert into best26.likes as existing(post_id,user_id,side) values(p_post,p_user,p_side)
  on conflict(post_id,user_id) do update set side=excluded.side,updated_at=clock_timestamp()
  where existing.side is distinct from excluded.side;
 end if;
end $$;
create function best26.delete_own_post(p_post uuid,p_user uuid) returns boolean
language plpgsql security definer set search_path = pg_catalog, best26 as $$
begin
 update best26.posts set status='deleted'
 where id=p_post and author_id=p_user and status <> 'deleted';
 return found;
end $$;
revoke all on all tables in schema best26 from public, anon, authenticated;
revoke execute on all functions in schema best26 from public, anon, authenticated;
grant select on all tables in schema best26 to best26_app;
grant insert(id,nickname), update(nickname) on best26.profiles to best26_app;
grant insert on best26.topics, best26.ai_generations, best26.posts, best26.reports to best26_app;
grant update(state,answer,usage_json,error_code) on best26.ai_generations to best26_app;
grant execute on function best26.set_like(uuid,uuid,text), best26.delete_own_post(uuid,uuid) to best26_app;
commit;
