-- Undo a package approval in ONE transaction.
-- Before this, the admin deleted the quote's agency bills itself and then called reset_quote_approval:
-- if the second call failed, the quote stayed "approved" but no longer owed the agency anything.
-- Now both steps happen together or not at all.
-- Money already paid against those bills is kept: deleting a bill removes its allocations
-- (agency_payment_allocations.bill_id is ON DELETE CASCADE), so that money counts as an advance to the agency,
-- exactly as before. reset_quote_approval is unchanged and still does the rest (unlink ticket, optional cancel).

create or replace function public.undo_quote_approval(p_quote_id uuid, p_cancel_invoice boolean)
returns void language plpgsql set search_path = '' as $$
declare q public.package_quotes;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  select * into q from public.package_quotes where id = p_quote_id for update;
  if not found then raise exception 'Quote not found'; end if;
  if q.status <> 'approved' then raise exception 'This quote is not approved.' using errcode = 'check_violation'; end if;
  delete from public.agency_bills where quote_id = q.id;
  perform public.reset_quote_approval(q.id, coalesce(p_cancel_invoice, false));
end; $$;

revoke all on function public.undo_quote_approval(uuid, boolean) from public, anon;
grant execute on function public.undo_quote_approval(uuid, boolean) to authenticated;
