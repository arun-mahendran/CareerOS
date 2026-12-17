import { AdminPage, Empty, Panel } from "@/components/admin/ui";

export function BackendRequired({ title, titleClassName, sub, crumbs = [] }: { title: string; titleClassName?: string; sub: string; crumbs?: { label: string; to?: string }[] }) {
  return (
    <AdminPage title={title} {...(titleClassName ? { titleClassName } : {})} sub={sub} crumbs={crumbs} live>
      <Panel title="Live backend not connected">
        <Empty text="This page shows real server records only. Set VITE_API_URL to your CareerOS FastAPI URL and sign in as an admin." />
      </Panel>
    </AdminPage>
  );
}
