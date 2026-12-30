begin;
set local role service_role;
do $$
declare g uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); x jsonb; d date:=(now() at time zone 'America/New_York')::date;
begin
assert not exists(select 1 from family_benefits.items);
x:=public.momnie_benefits('create','Paul',jsonb_build_object('id',g,'kind','gift','provider','Test market','category','Retail','owner_name','Shana','lead_days',30,'due',d+30,'secrets',jsonb_build_object('number','0001234567','pin','0032')));
assert jsonb_array_length(x->'tasks')=1 and not x::text like '%0001234567%' and not x::text like '%"pin"%';
x:=public.momnie_benefits('reveal','Shana',jsonb_build_object('id',g,'revision',1));
assert x->>'pin'='0032';
x:=public.momnie_benefits('balance','Paul',jsonb_build_object('id',g,'revision',1,'amount',100));
x:=public.momnie_benefits('balance','Paul',jsonb_build_object('id',g,'revision',2,'amount',0,'spent',true));
assert x#>>'{items,0,status}'='used' and (x#>>'{items,0,recovered}')::numeric=100 and jsonb_array_length(x->'tasks')=0;
x:=public.momnie_benefits('create','Paul',jsonb_build_object('id',c,'kind','claim','provider','Example','category','Insurance','title','Private claim','owner_name','Paul','lead_days',30,'months',3,'due',d));
assert not (x->'tasks')::text like '%Private claim%';
x:=public.momnie_benefits('submit','Paul',jsonb_build_object('id',c,'revision',1,'follow_up',d+14));
assert jsonb_array_length(x->'tasks')=0;
update family_benefits.items set due=d-1 where id=c;
x:=public.momnie_benefits('tick','System','{}');
assert (select count(*) from family_benefits.items where kind='claim')=2;
x:=public.momnie_benefits('receive','Paul',jsonb_build_object('id',c,'revision',3,'amount','93.75'));
assert (select recovered from family_benefits.items where id=c)=93.75;
end $$;
select 'passed' tests;
rollback;
