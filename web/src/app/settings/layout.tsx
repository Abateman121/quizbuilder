import NavSidebar from "@/components/NavSidebar";

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen">
      <NavSidebar />
      <main className="flex-1 min-w-0 px-4 py-5 md:px-10 md:py-8">{children}</main>
    </div>
  );
}
