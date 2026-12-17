ALTER TABLE instances ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE instances ADD COLUMN colour_slot INTEGER NOT NULL DEFAULT 0;
UPDATE instances SET sort_order = (
  SELECT count(*) FROM instances AS earlier
   WHERE earlier.created_at < instances.created_at
      OR (earlier.created_at = instances.created_at AND earlier.id < instances.id)
);
UPDATE instances SET colour_slot = sort_order;
CREATE TABLE instance_colour_counter (
  id        INTEGER PRIMARY KEY CHECK (id = 1),
  next_slot INTEGER NOT NULL
);
INSERT INTO instance_colour_counter (id, next_slot) SELECT 1, count(*) FROM instances;
