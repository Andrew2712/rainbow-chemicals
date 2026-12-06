create table if not exists users(id uuid primary key default gen_random_uuid(),name text not null,email text unique not null,password text not null,role text not null check(role in ('Admin','Export','Import','Management')),active boolean not null default true,failures integer default 0,locked_until timestamptz);
create table if not exists sessions(token text primary key,user_id uuid references users,created timestamptz default now(),seen timestamptz default now());
create index if not exists sessions_user on sessions(user_id);
create table if not exists drafts(owner uuid references users,key text,content jsonb not null,primary key(owner,key));
create table if not exists invitations(user_id uuid primary key references users,token text unique not null,expires timestamptz not null);
create table if not exists templates(key text not null,version int not null,definition jsonb not null,primary key(key,version));
create table if not exists counters(department text,year int,value int,primary key(department,year));
create table if not exists tickets(id uuid primary key default gen_random_uuid(),number text unique not null,department text not null,workflow text not null,version int not null,revision int not null default 1,created timestamptz default now(),data jsonb not null,foreign key(workflow,version) references templates(key,version));
create index if not exists ticket_scope on tickets(department,created desc);
create table if not exists charges(id uuid primary key default gen_random_uuid(),name text unique not null,category text not null,percent boolean not null,active boolean default true);
create table if not exists files(id uuid primary key,ticket uuid not null references tickets,task uuid,name text not null,mime text not null,category text not null,bytes integer not null);
create table if not exists documents(id uuid primary key default gen_random_uuid(),ticket uuid not null references tickets,kind text not null,author uuid references users,status text not null default 'Draft',version int not null default 1);
create table if not exists versions(document uuid references documents,version int,content jsonb not null,author uuid references users,created timestamptz default now(),primary key(document,version));
create table if not exists deliveries(document uuid references documents,version int,recipient text not null,provider text not null,sent timestamptz default now(),primary key(document,version));
create table if not exists activity(id bigint generated always as identity primary key,ticket uuid references tickets,actor uuid references users,action text not null,detail jsonb default '{}',created timestamptz default now());
create index if not exists activity_ticket on activity(ticket,id desc);
create table if not exists notifications(id bigint generated always as identity primary key,user_id uuid references users,ticket uuid references tickets,message text not null,seen boolean default false,created timestamptz default now());
alter table notifications add column if not exists event_key text;
create unique index if not exists notification_event on notifications(event_key);
create table if not exists rate_windows(key text primary key, hits int not null, expires timestamptz not null);
create or replace function immutable() returns trigger language plpgsql as $$begin raise exception 'Append-only record'; end$$;
do $$ declare t text; begin foreach t in array array['activity','versions','templates','deliveries'] loop
 if not exists(select from pg_trigger where tgrelid=to_regclass(t) and tgname='immutable_'||t) then execute format('create trigger %I before update or delete on %I for each row execute function immutable()', 'immutable_'||t,t); end if;
end loop;end$$;


