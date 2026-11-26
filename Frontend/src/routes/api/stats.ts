import { createFileRoute } from "@tanstack/react-router";
import { buildStats } from "@/lib/mock-data";

export const Route = createFileRoute("/api/stats")({
  server: {
    handlers: {
      GET: async () => {
        await new Promise((r) => setTimeout(r, 400));
        return Response.json(buildStats());
      },
    },
  },
});
