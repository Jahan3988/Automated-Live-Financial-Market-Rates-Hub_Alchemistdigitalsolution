import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { AdminConsole, AdminLogin } from "@/components/admin/admin-console";
import { hasAdminSession } from "@/lib/admin/admin-auth";

export const metadata: Metadata = {
  title: "Operations Console",
  description: "Protected market-data synchronization and provider monitoring.",
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return (
    <Suspense fallback={<AdminGateFallback />}>
      <AdminAccess />
    </Suspense>
  );
}

async function AdminAccess() {
  await connection();
  const configured = Boolean(process.env.MARKET_DATA_ADMIN_SECRET);
  if (!configured) {
    return (
      <AdminLogin
        configured={false}
        message="Administrator access is not configured on this deployment."
      />
    );
  }
  if (!(await hasAdminSession())) {
    return <AdminLogin configured />;
  }
  return <AdminConsole />;
}

function AdminGateFallback() {
  return (
    <main className="admin-auth-shell admin-auth-shell--loading">
      <span className="admin-auth-shell__brand">PAK MARKET / OPERATIONS</span>
      <span className="admin-auth-shell__loading">Verifying administrator session</span>
    </main>
  );
}
