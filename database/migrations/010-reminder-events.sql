CREATE TABLE IF NOT EXISTS reminder_events (
  kit_id INT NOT NULL,
  event_type VARCHAR(16) NOT NULL,
  occurrence_key VARCHAR(160) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (kit_id, event_type, occurrence_key)
);
