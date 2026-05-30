-- Cue — Restaurant pre-order queue system
-- Run this in your Supabase SQL editor

-- ─────────────────────────────────────────────
-- CORE TABLES
-- ─────────────────────────────────────────────

CREATE TABLE restaurants (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name         TEXT NOT NULL,
  slug         TEXT UNIQUE NOT NULL, -- used in QR: cue.app/join/{slug}
  address      TEXT,
  phone        TEXT,
  total_tables INT  NOT NULL DEFAULT 10,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Staff authenticated via Supabase Auth
CREATE TABLE staff (
  id            UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin', 'host', 'kitchen')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE menu_categories (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  sort_order    INT  NOT NULL DEFAULT 0
);

CREATE TABLE menu_items (
  id            UUID    PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID    NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  category_id   UUID    REFERENCES menu_categories(id) ON DELETE SET NULL,
  name          TEXT    NOT NULL,
  description   TEXT,
  price         NUMERIC(10,2) NOT NULL,
  prep_time_mins INT    NOT NULL DEFAULT 15,
  is_available  BOOLEAN NOT NULL DEFAULT TRUE,
  image_url     TEXT,
  sort_order    INT     NOT NULL DEFAULT 0
);

-- Physical tables inside the restaurant
CREATE TABLE tables (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  table_number  TEXT NOT NULL,
  capacity      INT  NOT NULL DEFAULT 4,
  status        TEXT NOT NULL DEFAULT 'available'
                  CHECK (status IN ('available', 'occupied', 'reserved', 'cleaning')),
  occupied_at   TIMESTAMPTZ,
  UNIQUE (restaurant_id, table_number)
);

-- One row per waiting party
CREATE TABLE queue_entries (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id       UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  customer_name       TEXT NOT NULL,
  party_size          INT  NOT NULL CHECK (party_size > 0),
  phone               TEXT,
  status              TEXT NOT NULL DEFAULT 'waiting'
                        CHECK (status IN ('waiting', 'called', 'seated', 'left', 'no_show')),
  estimated_wait_mins INT,
  position            INT,
  joined_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  called_at           TIMESTAMPTZ,
  seated_at           TIMESTAMPTZ,
  left_at             TIMESTAMPTZ,
  table_id            UUID REFERENCES tables(id) ON DELETE SET NULL
);

-- Pre-orders linked to a queue entry
CREATE TABLE orders (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_entry_id   UUID NOT NULL REFERENCES queue_entries(id) ON DELETE CASCADE,
  restaurant_id    UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  status           TEXT NOT NULL DEFAULT 'draft'
                     CHECK (status IN (
                       'draft', 'confirmed', 'scheduled',
                       'sent_to_kitchen', 'in_progress', 'ready', 'served', 'cancelled'
                     )),
  scheduled_fire_at TIMESTAMPTZ, -- when the system sends this to the kitchen
  total_amount     NUMERIC(10,2) NOT NULL DEFAULT 0,
  notes            TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE order_items (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id             UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id         UUID NOT NULL REFERENCES menu_items(id),
  item_name            TEXT    NOT NULL, -- snapshot at order time
  item_price           NUMERIC(10,2) NOT NULL,
  prep_time_mins       INT     NOT NULL,
  quantity             INT     NOT NULL DEFAULT 1 CHECK (quantity > 0),
  special_instructions TEXT
);

-- Ground-truth occupancy data for predictive model training
CREATE TABLE table_occupancy_log (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id   UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  table_id        UUID REFERENCES tables(id) ON DELETE SET NULL,
  queue_entry_id  UUID REFERENCES queue_entries(id) ON DELETE SET NULL,
  party_size      INT,
  seated_at       TIMESTAMPTZ NOT NULL,
  vacated_at      TIMESTAMPTZ,
  duration_mins   INT,          -- filled in when table is freed
  day_of_week     INT,          -- 0 = Sunday
  hour_of_day     INT,
  had_preorder    BOOLEAN NOT NULL DEFAULT FALSE
);


-- ─────────────────────────────────────────────
-- TIMING ENGINE
-- ─────────────────────────────────────────────

-- Returns when the kitchen should receive an order.
-- fire_at = joined_at + estimated_wait - max(item_prep_time)
-- If the result is in the past, we fire immediately.
CREATE OR REPLACE FUNCTION calculate_fire_at(p_order_id UUID)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_joined_at      TIMESTAMPTZ;
  v_wait_mins      INT;
  v_max_prep       INT;
  v_fire_at        TIMESTAMPTZ;
BEGIN
  SELECT qe.joined_at, qe.estimated_wait_mins
  INTO   v_joined_at, v_wait_mins
  FROM   orders o
  JOIN   queue_entries qe ON qe.id = o.queue_entry_id
  WHERE  o.id = p_order_id;

  SELECT COALESCE(MAX(prep_time_mins), 15)
  INTO   v_max_prep
  FROM   order_items
  WHERE  order_id = p_order_id;

  v_fire_at := v_joined_at + (COALESCE(v_wait_mins, 20) - v_max_prep) * INTERVAL '1 minute';

  -- Never fire in the past — fire immediately if window already passed
  RETURN GREATEST(v_fire_at, NOW());
END;
$$;

-- When host updates estimated wait time, recalculate fire_at for all pending orders
CREATE OR REPLACE FUNCTION recalculate_fire_times()
RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.estimated_wait_mins IS DISTINCT FROM OLD.estimated_wait_mins THEN
    UPDATE orders
    SET    scheduled_fire_at = calculate_fire_at(id),
           updated_at = NOW()
    WHERE  queue_entry_id = NEW.id
      AND  status = 'scheduled';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_queue_wait_changed
  AFTER UPDATE OF estimated_wait_mins ON queue_entries
  FOR EACH ROW EXECUTE FUNCTION recalculate_fire_times();

-- Auto-update updated_at on orders
CREATE OR REPLACE FUNCTION touch_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$;

CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- ─────────────────────────────────────────────
-- ROW LEVEL SECURITY
-- ─────────────────────────────────────────────

ALTER TABLE restaurants        ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff              ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_categories    ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_items         ENABLE ROW LEVEL SECURITY;
ALTER TABLE tables             ENABLE ROW LEVEL SECURITY;
ALTER TABLE queue_entries      ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders             ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items        ENABLE ROW LEVEL SECURITY;
ALTER TABLE table_occupancy_log ENABLE ROW LEVEL SECURITY;

-- Helper: get logged-in staff member's restaurant
CREATE OR REPLACE FUNCTION my_restaurant_id()
RETURNS UUID
LANGUAGE SQL SECURITY DEFINER STABLE AS $$
  SELECT restaurant_id FROM staff WHERE id = auth.uid();
$$;

-- Restaurants
CREATE POLICY "staff_read_restaurant"  ON restaurants FOR SELECT USING (id = my_restaurant_id());
CREATE POLICY "admin_update_restaurant" ON restaurants FOR UPDATE USING (id = my_restaurant_id());

-- Staff
CREATE POLICY "staff_read_coworkers" ON staff FOR SELECT USING (restaurant_id = my_restaurant_id());

-- Menu categories
CREATE POLICY "public_read_categories" ON menu_categories FOR SELECT USING (TRUE);
CREATE POLICY "admin_manage_categories" ON menu_categories FOR ALL USING (restaurant_id = my_restaurant_id());

-- Menu items
CREATE POLICY "public_read_menu" ON menu_items FOR SELECT USING (is_available = TRUE);
CREATE POLICY "admin_manage_menu"  ON menu_items FOR ALL USING (restaurant_id = my_restaurant_id());

-- Tables (staff only)
CREATE POLICY "staff_manage_tables" ON tables FOR ALL USING (restaurant_id = my_restaurant_id());

-- Queue entries — customers write, everyone reads, staff update
CREATE POLICY "anyone_join_queue"    ON queue_entries FOR INSERT WITH CHECK (TRUE);
CREATE POLICY "anyone_read_queue"    ON queue_entries FOR SELECT USING (TRUE);
CREATE POLICY "staff_update_queue"   ON queue_entries FOR UPDATE USING (restaurant_id = my_restaurant_id());
CREATE POLICY "staff_delete_queue"   ON queue_entries FOR DELETE USING (restaurant_id = my_restaurant_id());

-- Orders — customers write, everyone reads, staff update
CREATE POLICY "anyone_place_order"   ON orders FOR INSERT WITH CHECK (TRUE);
CREATE POLICY "anyone_read_orders"   ON orders FOR SELECT USING (TRUE);
CREATE POLICY "staff_update_orders"  ON orders FOR UPDATE USING (restaurant_id = my_restaurant_id());

-- Order items
CREATE POLICY "anyone_add_items"     ON order_items FOR INSERT WITH CHECK (TRUE);
CREATE POLICY "anyone_read_items"    ON order_items FOR SELECT USING (TRUE);

-- Occupancy log (staff only)
CREATE POLICY "staff_manage_log"     ON table_occupancy_log FOR ALL USING (restaurant_id = my_restaurant_id());


-- ─────────────────────────────────────────────
-- REALTIME
-- ─────────────────────────────────────────────

ALTER PUBLICATION supabase_realtime ADD TABLE queue_entries;
ALTER PUBLICATION supabase_realtime ADD TABLE orders;
ALTER PUBLICATION supabase_realtime ADD TABLE tables;


-- ─────────────────────────────────────────────
-- SEED DATA (remove before production)
-- ─────────────────────────────────────────────

INSERT INTO restaurants (id, name, slug, address, total_tables) VALUES
  ('a1000000-0000-0000-0000-000000000001', 'Spice Garden', 'spice-garden', 'MG Road, Bengaluru', 12);

INSERT INTO menu_categories (id, restaurant_id, name, sort_order) VALUES
  ('b1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'Starters', 1),
  ('b1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', 'Mains',    2),
  ('b1000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000001', 'Drinks',   3);

INSERT INTO menu_items (restaurant_id, category_id, name, description, price, prep_time_mins) VALUES
  ('a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'Paneer Tikka',    'Grilled cottage cheese with spices',  280, 12),
  ('a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'Veg Spring Rolls','Crispy rolls with vegetables',         180,  8),
  ('a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000002', 'Butter Chicken',  'Creamy tomato chicken curry',          380, 20),
  ('a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000002', 'Dal Makhani',     'Slow-cooked black lentils',            260, 25),
  ('a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000002', 'Veg Biryani',     'Fragrant basmati with spiced veggies', 320, 20),
  ('a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000003', 'Mango Lassi',     'Sweet yogurt drink',                  120,  3),
  ('a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000003', 'Masala Chai',     'Spiced ginger tea',                    80,  5);

INSERT INTO tables (restaurant_id, table_number, capacity) VALUES
  ('a1000000-0000-0000-0000-000000000001', 'T1', 2),
  ('a1000000-0000-0000-0000-000000000001', 'T2', 2),
  ('a1000000-0000-0000-0000-000000000001', 'T3', 4),
  ('a1000000-0000-0000-0000-000000000001', 'T4', 4),
  ('a1000000-0000-0000-0000-000000000001', 'T5', 4),
  ('a1000000-0000-0000-0000-000000000001', 'T6', 6),
  ('a1000000-0000-0000-0000-000000000001', 'T7', 6),
  ('a1000000-0000-0000-0000-000000000001', 'T8', 8);
