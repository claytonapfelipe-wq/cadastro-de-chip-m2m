-- Atualização cruzada dos painéis para colaboradores conectados.
-- Os usuários seguem sujeitos às políticas de leitura RLS existentes.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY[
   'reseller_invoices','reseller_installment_plans','reseller_installments',
   'reseller_service_orders','reseller_charges','reseller_vehicle_counts',
   'reseller_vehicle_movements'
 ] LOOP
   IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime'
       AND schemaname='public' AND tablename=t
   ) THEN
     EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
   END IF;
 END LOOP;
END $$;
