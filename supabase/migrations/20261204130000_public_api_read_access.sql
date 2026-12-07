begin;

alter table public.rate_history
    add column source_name text,
    add constraint rate_history_source_name_check
        check (source_name is null or btrim(source_name) <> '');

create function public.set_rate_history_source_name()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
    if new.source_name is null then
        select rate.source_name
        into new.source_name
        from public.latest_rates as rate
        where rate.id = new.rate_id;
    end if;
    return new;
end;
$$;

revoke all on function public.set_rate_history_source_name()
    from public, anon, authenticated;

create trigger rate_history_set_source_name
before insert on public.rate_history
for each row
execute function public.set_rate_history_source_name();

comment on column public.rate_history.source_name is
    'Provider name captured with each new snapshot; null for snapshots predating this column.';

commit;
