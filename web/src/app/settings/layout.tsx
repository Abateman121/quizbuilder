import NavSidebar from "@/components/NavSidebar";

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen">
      <NavSidebar />
      <main className="flex-1 min-w-0 px-10 py-8">{children}</main>
    </div>
  );
}
