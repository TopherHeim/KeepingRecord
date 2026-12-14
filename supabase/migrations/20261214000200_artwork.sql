-- The pending albums are the durable queue. One cache row coordinates all
-- collectors who need the same lookup. No collector identity goes in the cache.
create schema if not exists private;
create table if not exists private.artwork_jobs (
    key text primary key,
    due_at timestamptz not null default now(),
    lease uuid,
    attempts integer not null default 0,
    result jsonb,
    expires_at timestamptz
);
alter table private.artwork_jobs enable row level security;
revoke all on private.artwork_jobs from public, anon, authenticated;
create index if not exists artwork_due on private.artwork_jobs(due_at) where result is null;

create index if not exists artwork_expiry on private.artwork_jobs(expires_at) where expires_at is not null;

alter table public.albums
    add column if not exists discogs_release_id bigint,
    add column if not exists artwork_key text,
    add column if not exists artwork_state text;
create index if not exists albums_pending_art on public.albums(artwork_key)
    where artwork_state = 'pending';

create or replace function private.prepare_artwork() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    cached jsonb;
    identity_text text;
begin
    if tg_op = 'UPDATE' and (new.artist, new.title) is distinct from (old.artist, old.title)
        and new.discogs_release_id is not distinct from old.discogs_release_id then
        new.discogs_release_id := null;
    end if;
    new.artwork_state := 'ready';
    new.artwork_key := null;
    if nullif(new.cover_url, '') is not null and coalesce(new.spine_color, '') not in ('', '#222222') then
        return new;
    end if;

    -- Never share a collector-supplied image as a match for an artist/title.
    -- Existing images are keyed by URL for color extraction only.
    if nullif(new.cover_url, '') is not null then
        identity_text := 'color:' || new.cover_url;
    elsif new.discogs_release_id > 0 then
        identity_text := 'release:' || new.discogs_release_id;
    else
        identity_text := jsonb_build_array(lower(trim(new.artist)), lower(trim(new.title)))::text;
    end if;
    new.artwork_key := encode(sha256(convert_to(identity_text, 'UTF8')), 'hex');
    insert into private.artwork_jobs as j (key) values (new.artwork_key)
        on conflict (key) do update set result = null, expires_at = null, attempts = 0,
            lease = null, due_at = now() where j.expires_at <= now();
    select result into cached from private.artwork_jobs where key = new.artwork_key;
    if cached is null then
        new.artwork_state := 'pending';
    elsif cached = '{}'::jsonb then
        new.artwork_state := 'unavailable';
    else
        new.cover_url := coalesce(nullif(new.cover_url, ''), cached->>'url');
        if coalesce(new.spine_color, '') in ('', '#222222') then
            new.spine_color := cached->>'color';
        end if;
        if coalesce(new.genre, '') = '' then new.genre := coalesce(cached->>'genre', new.genre); end if;
        if coalesce(new.year, '') in ('', 'Unknown', '0') then new.year := coalesce(cached->>'year', new.year); end if;
        new.artwork_key := null;
    end if;
    return new;
end;
$$;
revoke execute on function private.prepare_artwork() from public, anon, authenticated;
drop trigger if exists prepare_album_artwork on public.albums;
create trigger prepare_album_artwork before insert or update of artist, title, cover_url,
    spine_color, discogs_release_id, artwork_key, artwork_state on public.albums
    for each row execute function private.prepare_artwork();

-- Seed only incomplete legacy rows. Reapplying the migration leaves existing jobs alone.
update public.albums set cover_url = cover_url
    where artwork_state is null and (coalesce(cover_url, '') = '' or coalesce(spine_color, '') in ('', '#222222'));

-- One scheduled invocation per minute across all workers. Leases expire if
-- a function is interrupted. Discard orphaned work and expired match data.
create table if not exists private.artwork_clock (
    singleton boolean primary key check (singleton), resume_at timestamptz not null
);
alter table private.artwork_clock enable row level security;
revoke all on private.artwork_clock from public, anon, authenticated;
insert into private.artwork_clock values (true, now()) on conflict do nothing;

create or replace function public.claim_artwork()
returns table (job_key text, token uuid, artist text, title text, release_id bigint, image_url text)
language plpgsql security definer set search_path = '' as $$
begin
    if not exists (select from private.artwork_jobs where due_at <= now() and result is null)
       and not exists (select from private.artwork_jobs where expires_at <= now()) then
        return;
    end if;
    update private.artwork_clock set resume_at = now() + interval '55 seconds'
        where singleton and resume_at <= now();
    if not found then return; end if;

    delete from private.artwork_jobs j
        where j.expires_at <= now() or (j.result is null and j.due_at <= now()
            and not exists (select from public.albums a where a.artwork_state = 'pending' and a.artwork_key = j.key));

    return query
    with batch as (
        select j.key from private.artwork_jobs j
        where j.result is null and j.due_at <= now()
        order by j.due_at, j.key limit 16 for update skip locked
    ), claimed as (
        update private.artwork_jobs j set lease = gen_random_uuid(), due_at = now() + interval '90 seconds'
        from batch where j.key = batch.key returning j.key, j.lease
    )
    select c.key, c.lease, a.artist, a.title, a.discogs_release_id, nullif(a.cover_url, '')
    from claimed c cross join lateral (
        select * from public.albums a where a.artwork_key = c.key and a.artwork_state = 'pending' limit 1
    ) a;
end;
$$;

create or replace function public.finish_artwork(
    job_key text, token uuid, payload jsonb, cooldown integer default 0
) returns void language plpgsql security definer set search_path = '' as $$
declare
    tries integer;
begin
    select attempts + 1 into tries from private.artwork_jobs
        where key = job_key and lease = token for update;
    if not found then return; end if;

    if cooldown > 0 then
        update private.artwork_clock set resume_at = greatest(resume_at, now() + make_interval(secs => cooldown));
        update private.artwork_jobs set lease = null, due_at = now() + make_interval(secs => cooldown)
            where key = job_key;
        return;
    end if;

    if payload is null and tries < 4 then
        update private.artwork_jobs set attempts = tries, lease = null,
            due_at = now() + (array[2, 10, 60])[tries] * interval '1 minute'
            where key = job_key;
        return;
    end if;

    update private.artwork_jobs set result = coalesce(payload, '{}'::jsonb),
        lease = null, expires_at = now() + interval '5 hours'
        where key = job_key;
    -- Re-run the trigger against current values. Edited and removed records
    -- no longer match the leased key. A user-supplied field always wins.
    update public.albums set cover_url = cover_url
        where artwork_key = job_key and artwork_state = 'pending';
end;
$$;
revoke execute on function public.claim_artwork() from public, anon, authenticated;
revoke execute on function public.finish_artwork(text, uuid, jsonb, integer) from public, anon, authenticated;
grant execute on function public.claim_artwork() to service_role;
grant execute on function public.finish_artwork(text, uuid, jsonb, integer) to service_role;

-- Only send completed changes for albums still pending on the current device.
create or replace function public.my_artwork_updates(pending_ids uuid[])
returns table (id uuid, artist text, title text, cover_url text, spine_color text,
    genre text, year text, artwork_state text)
language sql stable security invoker set search_path = '' as $$
    select a.id, a.artist, a.title, a.cover_url, a.spine_color, a.genre, a.year, a.artwork_state
    from public.albums a
    where a.user_id = (select auth.uid()) and a.id = any(pending_ids)
        and a.artwork_state in ('ready', 'unavailable')
    order by a.id limit 250;
$$;
revoke execute on function public.my_artwork_updates(uuid[]) from public, anon;
grant execute on function public.my_artwork_updates(uuid[]) to authenticated;
