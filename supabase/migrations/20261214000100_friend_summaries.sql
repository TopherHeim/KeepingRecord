-- Also supports the collection loader's deterministic newest-first ordering.
create index if not exists albums_owner_added_id_idx
    on public.albums (user_id, added_at desc, id desc);

-- One roster page, or one on-demand comparison. Keep the caller's RLS policies.
create or replace function public.friend_summaries(
    collector_ids uuid[], compare_with uuid default null
)
returns table (
    collector_id uuid, records bigint, top_genre text,
    genres bigint, decades bigint, common bigint
)
language sql stable security invoker
set search_path = ''
as $$
    with requested as (
        select distinct id
        from unnest(collector_ids[1:24]) as ids(id)
    ), mine as (
        select distinct lower(trim(artist)) as artist, lower(trim(title)) as title
        from public.albums
        where compare_with is not null and user_id = compare_with
          and coalesce(status, '') in ('', 'collection')
    )
    select r.id, count(a.id),
           mode() within group (order by nullif(a.genre, '')),
           count(distinct nullif(a.genre, '')),
           count(distinct case when a.year ~ '^(19[0-9]{2}|20[0-9]{2}|2100)$'
                               then a.year::integer / 10 end),
           count(m.title) filter (where r.id <> compare_with)
    from requested r
    left join public.albums a on a.user_id = r.id
        and coalesce(a.status, '') in ('', 'collection')
    left join mine m on compare_with is not null
        and m.artist = lower(trim(a.artist)) and m.title = lower(trim(a.title))
    group by r.id;
$$;

revoke execute on function public.friend_summaries(uuid[], uuid) from public;
grant execute on function public.friend_summaries(uuid[], uuid) to anon, authenticated;
