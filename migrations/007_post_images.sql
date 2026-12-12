-- An optional picture for announcements and activities, shown to the left of each entry.
-- The key points to a resized WebP copy under UPLOADS_DIR/posts (the original is not kept).
ALTER TABLE announcements ADD COLUMN image_key TEXT;
ALTER TABLE events ADD COLUMN image_key TEXT;
