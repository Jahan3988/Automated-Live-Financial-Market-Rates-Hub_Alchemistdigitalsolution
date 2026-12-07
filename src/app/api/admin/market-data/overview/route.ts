import { adminApiError, adminApiSuccess, logAdminApiFailure, requireAdminSession } from "@/lib/admin/admin-api";
import { fetchAdminMonitoring } from "@/lib/admin/admin-data";

export async function GET(request: Request): Promise<Response> {
  const unauthorized = requireAdminSession(request);
  if (unauthorized) {
    return unauthorized;
  }

  try {
    const data = await fetchAdminMonitoring();
    return adminApiSuccess(data, { count: data.categories.length });
  } catch (error) {
    logAdminApiFailure("monitoring_overview", error);
    return adminApiError(
      503,
      "monitoring_unavailable",
      error instanceof Error && error.message === "Administrator database access is not configured."
        ? error.message
        : "Unable to load current provider monitoring data.",
    );
  }
}
