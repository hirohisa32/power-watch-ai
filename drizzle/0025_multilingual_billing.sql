ALTER TABLE "api_usage"
  ADD COLUMN "render_id" uuid REFERENCES "final_renders"("id") ON DELETE SET NULL,
  ADD COLUMN "language" "project_language",
  ADD COLUMN "voice_accounting" jsonb;
CREATE INDEX "api_usage_render_idx" ON "api_usage" ("render_id");
CREATE UNIQUE INDEX "api_usage_render_provider_request_unique"
  ON "api_usage" ("render_id", "provider", "operation", "request_id");
ALTER TABLE "project_cost_settlements" ADD COLUMN "breakdown" jsonb;
