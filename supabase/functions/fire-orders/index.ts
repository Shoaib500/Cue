// Supabase Edge Function — runs every minute via pg_cron
// Finds scheduled orders whose fire_at has passed and sends them to the kitchen.
//
// Deploy: supabase functions deploy fire-orders
// Schedule in SQL: select cron.schedule('fire-orders', '* * * * *', 'select net.http_post(...)');

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

Deno.serve(async () => {
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  const { data, error } = await supabase
    .from("orders")
    .update({ status: "sent_to_kitchen", updated_at: new Date().toISOString() })
    .eq("status", "scheduled")
    .lte("scheduled_fire_at", new Date().toISOString())
    .select("id, queue_entry_id, restaurant_id");

  if (error) {
    console.error("fire-orders error:", error);
    return new Response(JSON.stringify({ error }), { status: 500 });
  }

  console.log(`Fired ${data?.length ?? 0} orders to kitchen`);
  return new Response(JSON.stringify({ fired: data?.length ?? 0 }), {
    headers: { "Content-Type": "application/json" },
  });
});
