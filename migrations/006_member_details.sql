-- More member details. Members edit these themselves on their account page, except member_no,
-- which only administrators set. Birthday is month and day only ('MM-DD').
ALTER TABLE users ADD COLUMN nickname TEXT;
ALTER TABLE users ADD COLUMN birthday TEXT;
ALTER TABLE users ADD COLUMN city TEXT;
ALTER TABLE users ADD COLUMN shirt_size TEXT;
ALTER TABLE users ADD COLUMN gear TEXT;
ALTER TABLE users ADD COLUMN interests TEXT;
ALTER TABLE users ADD COLUMN emergency_name TEXT;
ALTER TABLE users ADD COLUMN emergency_relation TEXT;
ALTER TABLE users ADD COLUMN emergency_phone TEXT;
ALTER TABLE users ADD COLUMN member_no TEXT;
CREATE UNIQUE INDEX users_member_no ON users(member_no COLLATE NOCASE) WHERE member_no IS NOT NULL;

-- Social media and website links. A member may have several on the same platform.
-- platform is a key from src/lib/member-profile.js; 'other' uses label as the platform name.
CREATE TABLE member_links (
  id       INTEGER PRIMARY KEY,
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  label    TEXT,
  url      TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX member_links_user ON member_links(user_id, position);
