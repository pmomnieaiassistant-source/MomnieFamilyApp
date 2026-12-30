-- Supabase schema snapshot. The public RPC is callable only from the trusted app backend.
create schema family_benefits;
revoke all on schema family_benefits from public, anon, authenticated;
grant usage on schema family_benefits to service_role;

create table family_benefits.items (
  id uuid primary key, revision integer not null default 1,
  kind text not null check (kind in ('card','gift','other','claim')),
  provider text not null check (length(provider) between 1 and 90),
  title text not null check (length(title) between 1 and 120),
  category text not null check (length(category) between 1 and 50),
  owner_name text not null check (owner_name in ('Paul','Shana')),
  stored text not null default '' check (length(stored)<=100),
  locations text not null default '' check (length(locations)<=240),
  notes text not null default '' check (length(notes)<=600),
  link text not null default '' check (length(link)<=500 and (link='' or link ~ '^https://[^[:space:]]+$')),
  amount numeric(12,2) check (amount between 0 and 9999999.99),
  due date check (due between date '1900-01-01' and date '2200-12-31'),
  no_expiry boolean not null default false,
  lead_days int not null check (lead_days between 0 and 365),
  months int not null check (months in (0,1,3,6,12)),
  anchor_day int, ends date, paused boolean not null default false,
  status text not null default 'open' check (status in ('open','submitted','received','denied','used','expired')),
  submitted date, follow_up date, closed date,
  recovered numeric(12,2) not null default 0 check (recovered>=0),
  checked date, secret_id uuid unique,
  tail text not null default '' check (length(tail)<=4),
  created timestamptz not null default now(),
  check (kind='gift' or (secret_id is null and due is not null)),
  check (kind<>'gift' or months=0),
  check (ends is null or ends>=due)
);
create table family_benefits.activity (
  item uuid not null references family_benefits.items,
  revision integer not null, actor text not null, happened timestamptz not null default now(),
  action text not null, balance numeric(12,2), value numeric(12,2) not null default 0,
  primary key(item,revision)
);
alter table family_benefits.items enable row level security;
alter table family_benefits.activity enable row level security;
revoke all on all tables in schema family_benefits from public, anon, authenticated;
grant select, insert, update on family_benefits.items to service_role;
grant select, insert on family_benefits.activity to service_role;

-- A new period is independent of the old claim. Pending claims retain their follow-up.
create function family_benefits.roll_periods(d date) returns void
language plpgsql security invoker set search_path='' as $$
declare r family_benefits.items; first_day date; next_due date;
begin
  for r in select * from family_benefits.items where due<d and months>0 and not paused for update loop
    first_day := date_trunc('month',r.due)::date;
    loop
      first_day := (first_day+make_interval(months=>r.months))::date;
      next_due := least(first_day+r.anchor_day-1, (first_day+interval '1 month - 1 day')::date);
      exit when next_due>=d;
    end loop;
    update family_benefits.items set revision=revision+1, months=0 where id=r.id;
    if r.ends is null or next_due<=r.ends then
      insert into family_benefits.items(id,kind,provider,title,category,owner_name,notes,link,amount,due,lead_days,months,anchor_day,ends)
        values(gen_random_uuid(),r.kind,r.provider,r.title,r.category,r.owner_name,r.notes,r.link,r.amount,next_due,r.lead_days,r.months,r.anchor_day,r.ends);
    end if;
  end loop;
  update family_benefits.items set status='expired',closed=due,revision=revision+1
    where due<d and status='open' and kind<>'claim' and not paused;
end $$;
revoke all on function family_benefits.roll_periods(date) from public,anon,authenticated;
grant execute on function family_benefits.roll_periods(date) to service_role;

create function public.momnie_benefits(op text, actor text, payload jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  d date := (now() at time zone 'America/New_York')::date;
  r family_benefits.items; previous family_benefits.items;
  key_id uuid := (payload->>'id')::uuid;
  v numeric; delta numeric := 0; details jsonb; num text; pin text; code text;
  reminders jsonb; records jsonb;
begin
  if op is null or actor is null or actor not in ('Paul','Shana') and not (actor='System' and op='tick') then raise exception 'parent'; end if;
  perform pg_advisory_xact_lock(72458122);
  if op not in ('list','tick','create') then
    select * into strict r from family_benefits.items where id=key_id for update;
    if r.revision is distinct from (payload->>'revision')::int then raise exception 'stale'; end if;
    previous := r;
  end if;
  if op='reveal' then
    if r.secret_id is null then raise exception 'missing'; end if;
    return (select decrypted_secret::jsonb from vault.decrypted_secrets where id=r.secret_id);
  end if;
  if op in ('create','edit') then
    if op='create' then
      r.id := key_id; r.revision := 1; r.created := now();
      r.kind := payload->>'kind'; r.status := 'open'; r.paused := false;
      r.tail := ''; r.recovered := 0;
    end if;
    r.provider := trim(payload->>'provider');
    r.title := case when r.kind='gift' then r.provider else trim(payload->>'title') end;
    r.category := trim(payload->>'category');
    r.owner_name := payload->>'owner_name';
    r.notes := coalesce(payload->>'notes','');
    r.link := coalesce(payload->>'link','');
    r.lead_days := (payload->>'lead_days')::int;
    r.due := nullif(payload->>'due','')::date;
    if r.kind <> 'gift' and r.due<d and r.due is distinct from previous.due then raise exception 'date'; end if;
    if r.due is distinct from previous.due then
      r.anchor_day := case when extract(day from r.due+1)=1 then 31 else extract(day from r.due)::int end;
    end if;
    r.no_expiry := r.due is null and coalesce(payload->>'expiry','')='none';
    r.months := coalesce((payload->>'months')::int,0);
    r.ends := nullif(payload->>'ends','')::date;
    if r.kind<>'gift' or op='create' then
      r.amount := nullif(payload->>'amount','')::numeric;
    end if;
    r.stored := coalesce(payload->>'stored','');
    r.locations := coalesce(payload->>'locations','');
    if r.kind='gift' then
      if op='create' and r.amount is not null then r.checked:=d; end if;
      r.status := case when r.amount=0 then 'used' when r.due<d then 'expired' else 'open' end;
      r.closed := case when r.status<>'open' then d end;
      if payload ? 'secrets' then
        num := trim(coalesce(payload#>>'{secrets,number}',''));
        pin := trim(coalesce(payload#>>'{secrets,pin}',''));
        code := trim(coalesce(payload#>>'{secrets,code}',''));
        if length(num)>128 or length(pin)>40 or length(code)>200 then raise exception 'length'; end if;
        details := jsonb_build_object('number',num,'pin',pin,'code',code);
        if num='' and pin='' and code='' then raise exception 'empty'; end if;
        if num<>'' and exists (
          select 1 from family_benefits.items b join vault.decrypted_secrets s on s.id=b.secret_id
          where b.id<>r.id and lower(b.provider)=lower(r.provider)
            and regexp_replace(s.decrypted_secret::jsonb->>'number','[ -]','','g')=regexp_replace(num,'[ -]','','g')
        ) then raise exception 'duplicate'; end if;
        r.tail := case when length(num)>6 then right(num,4) else '' end;
        if r.secret_id is null then r.secret_id := vault.create_secret(details::text);
        else perform vault.update_secret(r.secret_id,details::text); end if;
      end if;
    end if;
  elsif op='balance' and r.kind='gift' then
    v := (payload->>'amount')::numeric;
    if v is null or v<>round(v,2) then raise exception 'amount'; end if;
    if payload->>'spent'='true' then
      if r.amount is null or v>=r.amount then raise exception 'spend'; end if;
      delta := r.amount-v;
    end if;
    r.amount := v; r.checked := d;
    r.status := case when v=0 then 'used' when r.due<d then 'expired' else 'open' end;
    r.closed := case when r.status<>'open' then d end;
  elsif op='submit' and r.kind='claim' and r.status in ('open','submitted','denied') then
    r.follow_up := (payload->>'follow_up')::date;
    if r.follow_up is null or r.follow_up<d then raise exception 'date'; end if;
    if r.status<>'submitted' then r.submitted := d; end if;
    r.status := 'submitted'; r.closed := null;
  elsif (op='receive' and r.kind='claim' and r.status in ('open','submitted'))
     or (op='use' and r.kind in ('card','other') and r.status='open') then
    delta := (payload->>'amount')::numeric;
    if delta is null or delta<0 or delta>9999999.99 or delta<>round(delta,2) then raise exception 'amount'; end if;
    r.status := case when op='receive' then 'received' else 'used' end;
    r.closed:=d;
  elsif op='deny' and r.kind='claim' and r.status in ('submitted','open') then
    r.status:='denied'; r.closed:=d;
  elsif op='undo' and r.kind<>'gift' and r.status in ('used','received','denied','submitted') then
    delta := -r.recovered;
    r.status := case when r.status in ('received','denied') and r.submitted is not null then 'submitted' else 'open' end;
    if r.status='open' then r.submitted:=null; r.follow_up:=null; end if;
    r.closed:=null;
  elsif op='pause' and r.kind<>'gift' then r.paused:=not r.paused;
  elsif op not in ('tick','list') then raise exception 'invalid'; end if;

  if op not in ('tick','list') then
    r.recovered := r.recovered+delta;
    if op='create' then
      insert into family_benefits.items select r.*;
    else
      r.revision := r.revision+1;
      update family_benefits.items set
        (revision,provider,title,category,owner_name,stored,locations,notes,link,amount,due,no_expiry,lead_days,months,anchor_day,ends,paused,status,submitted,follow_up,closed,recovered,checked,secret_id,tail)=
        (r.revision,r.provider,r.title,r.category,r.owner_name,r.stored,r.locations,r.notes,r.link,r.amount,r.due,r.no_expiry,r.lead_days,r.months,r.anchor_day,r.ends,r.paused,r.status,r.submitted,r.follow_up,r.closed,r.recovered,r.checked,r.secret_id,r.tail)
        where id=r.id;
    end if;
    insert into family_benefits.activity(item,revision,actor,action,balance,value)
      values(r.id,r.revision,actor,op,r.amount,delta);
  end if;
  perform family_benefits.roll_periods(d);
  with scheduled as (
    select id, owner_name, kind, status, due, case when kind='claim' then 'Reimbursement' else title end as label,
      case when status='submitted' then follow_up
           when months>0 then greatest(due-lead_days, least((date_trunc('month',due)-make_interval(months=>months))::date+anchor_day, (date_trunc('month',due)-make_interval(months=>months-1))::date))
           else due-lead_days end as remind
    from family_benefits.items where not paused and status in ('open','submitted')
  ) select coalesce(jsonb_agg(to_jsonb(s)),'[]') into reminders from scheduled s where remind<=d;
  if op<>'tick' then
    select coalesce(jsonb_agg((to_jsonb(i)-'secret_id') || jsonb_build_object('protected',i.secret_id is not null)
      order by i.due nulls last,i.created desc),'[]') into records from family_benefits.items i;
  end if;
  return jsonb_build_object('items',records,'tasks',reminders,'today',d);
end $$;
revoke all on function public.momnie_benefits(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.momnie_benefits(text,text,jsonb) to service_role;
