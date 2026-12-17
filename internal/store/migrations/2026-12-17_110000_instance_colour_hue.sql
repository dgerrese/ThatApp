ALTER TABLE instances ADD COLUMN colour_hue INTEGER
  CHECK (colour_hue IS NULL OR (colour_hue BETWEEN 0 AND 355 AND colour_hue % 5 = 0));
