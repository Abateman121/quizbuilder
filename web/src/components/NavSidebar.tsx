"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { clearAuthCookies } from "@/lib/api";
import Icon, { Wordmark } from "@/components/Icon";

const NAV = [
  { href: "/tests",    label: "Tests",    icon: "tests"    },
  { href: "/results",  label: "Results",  icon: "results"  },
  { href: "/users",    label: "Users",    icon: "users"    },
  { href: "/settings", label: "Settings", icon: "settings" },
];

function hasAccessToken() {
  if (typeof document === "undefined") return false;
  return /(?:^|; )access_token=/.test(document.cookie);
}

export default function NavSidebar() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!hasAccessToken()) router.replace("/login");
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleLogout() {
    clearAuthCookies();
    router.push("/login");
  }

  return (
    <aside className="stage w-16 md:w-60 h-screen sticky top-0 shrink-0 flex flex-col border-r border-white/5">
      <div className="stage-glow w-56 h-56 -top-24 -left-20 bg-amber-500/25" />
      <div className="px-3 md:px-5 pt-5 pb-6">
        <Link href="/tests" className="flex items-center gap-2.5 group">
          <span className="relative">
            <span className="absolute inset-0 rounded-lg bg-amber-400/50 blur-md opacity-60 group-hover:opacity-100 transition" />
            <Image src="/icon-64.png" alt="QuizBuilder" width={30} height={30} className="relative shrink-0 rounded-lg" />
          </span>
          <Wordmark dark className="text-[19px] hidden md:inline" />
        </Link>
      </div>

      <nav className="flex-1 px-2 md:px-3 space-y-1">
        {NAV.map(({ href, label, icon }) => {
          const active = pathname === href || pathname.startsWith(href + "/");
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              title={label}
              className={`group relative flex items-center justify-center md:justify-start gap-3 px-2 md:px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                active
                  ? "bg-white/[0.08] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.06)]"
                  : "text-ink-300 hover:bg-white/[0.05] hover:text-white"
              }`}
            >
              {active && <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-amber-400 shadow-[0_0_12px_2px_rgb(255_173_33/0.6)]" />}
              <span className={`grid place-items-center w-7 h-7 rounded-lg transition ${active ? "tile tile-honey" : "text-ink-400 group-hover:text-amber-300"}`}>
                <Icon name={icon} className="w-[17px] h-[17px]" />
              </span>
              <span className="hidden md:inline">{label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="px-2 md:px-3 py-4">
        <button
          onClick={handleLogout}
          title="Sign out"
          className="w-full flex items-center justify-center md:justify-start gap-3 px-2 md:px-3 py-2.5 text-sm text-ink-400 hover:text-white rounded-xl hover:bg-white/[0.05] transition"
        >
          <span className="grid place-items-center w-7 h-7"><Icon name="logout" className="w-[17px] h-[17px]" /></span>
          <span className="hidden md:inline">Sign out</span>
        </button>
      </div>
    </aside>
  );
}
