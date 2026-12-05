import { expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { renderJobs } from "@/lib/db/schema";
import { processFinalRenderJob } from "@/lib/render/worker";

vi.mock("server-only", () => ({}));
const { getDb } = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("@/lib/db", () => ({ getDb }));

it("claims a duplicate queue delivery once before calling a paid provider", async () => {
  let jobStatus = "queued";
  const row = {
    job: { status: jobStatus, attempts: 0 },
    render: {
      id: "target-render",
      projectId: "project",
      renderInput: { localization: { sourceRenderId: "original" } },
    },
  };
  const query = {
    from: () => query,
    innerJoin: () => query,
    where: () => query,
    limit: async () => [structuredClone(row)],
  };
  const transaction = {
    update: (table: unknown) => ({
      set: (values: { status: string }) => ({
        where: (condition: Parameters<PgDialect["sqlToQuery"]>[0]) => {
          if (table === renderJobs && values.status === "rendering") {
            const claim = new PgDialect().sqlToQuery(condition);
            expect(claim.sql).toContain('"render_jobs"."status"');
            expect(claim.params).toContain("queued");
            return {
              returning: async () => {
                if (jobStatus !== "queued") return [];
                jobStatus = "rendering";
                return [{ id: "job" }];
              },
            };
          }
          if (table === renderJobs && values.status === "failed") jobStatus = "failed";
          return Promise.resolve();
        },
      }),
    }),
  };
  getDb.mockReturnValue({
    select: () => query,
    transaction: async (callback: (tx: typeof transaction) => Promise<unknown>) =>
      callback(transaction),
  });
  const translate = vi.fn().mockRejectedValue(new Error("mock translation rejected"));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const touchMedia = vi.fn();
    const dependencies = {
      translate,
      narration: { name: "mock", generate: touchMedia },
      render: touchMedia,
      upload: touchMedia,
      sign: touchMedia,
      probe: touchMedia,
      composeSpeech: touchMedia,
      download: touchMedia,
    } as unknown as NonNullable<Parameters<typeof processFinalRenderJob>[1]>;
    await Promise.all([
      processFinalRenderJob("job", dependencies),
      processFinalRenderJob("job", dependencies),
    ]);
    expect(jobStatus).toBe("failed");
    expect(translate).toHaveBeenCalledOnce();
    expect(touchMedia).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
