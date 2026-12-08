-- Preserve real emission instants; date-only legacy/backdated rows remain unknown.
alter table sale add column if not exists issued_at timestamptz;
alter table customer_payment add column if not exists issued_at timestamptz;
alter table sale add column if not exists history_xid xid8;
alter table customer_payment add column if not exists history_xid xid8;

update sale set issued_at=paid_at where issued_at is null
  and coalesce(source,'') not in ('VENDAS','PEDIDOS') and paid_at::date=emission_date;
update customer_payment set issued_at=created_at where issued_at is null
  and source='manual' and created_at::date=payment_date;
update sale set history_xid=pg_current_xact_id() where history_xid is null;
update customer_payment set history_xid=pg_current_xact_id() where history_xid is null;
alter table sale alter column history_xid set default pg_current_xact_id();
alter table sale alter column history_xid set not null;
alter table customer_payment alter column history_xid set default pg_current_xact_id();
alter table customer_payment alter column history_xid set not null;

create or replace function capture_history_issue_time() returns trigger language plpgsql as $$
begin
  if tg_table_name='sale' then
    if coalesce(new.source,'') in ('VENDAS','PEDIDOS') then new.issued_at=null;
    elsif new.issued_at is null and new.paid_at::date=new.emission_date then new.issued_at=new.paid_at;
    end if;
  else
    if new.source='legacy' then new.issued_at=null;
    elsif new.issued_at is null and new.created_at::date=new.payment_date then new.issued_at=new.created_at;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists capture_sale_issue_time on sale;
create trigger capture_sale_issue_time before insert on sale for each row execute function capture_history_issue_time();
drop trigger if exists capture_payment_issue_time on customer_payment;
create trigger capture_payment_issue_time before insert on customer_payment for each row execute function capture_history_issue_time();

create index if not exists idx_sale_history_issue on sale(emission_date desc,issued_at desc nulls last,id desc);
create index if not exists idx_sale_customer_history_issue on sale(customer_id,emission_date desc,issued_at desc nulls last,id desc);
create index if not exists idx_payment_history_issue on customer_payment(payment_date desc,issued_at desc nulls last,id desc);
create index if not exists idx_payment_customer_history_issue on customer_payment(customer_id,payment_date desc,issued_at desc nulls last,id desc);
create index if not exists idx_payment_receiver_history_issue on customer_payment(received_by,payment_date desc,issued_at desc nulls last,id desc);
