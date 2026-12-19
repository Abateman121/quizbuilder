"use client";

import { useState } from "react";
import Image from "next/image";
import { Wordmark } from "@/components/Icon";
import { useRouter } from "next/navigation";
import { api, setAuthCookies } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await api.post("/auth/login", { email, password });
      setAuthCookies(res.data.access_token, res.data.refresh_token);
      if (res.data.force_password_reset) {
        router.push("/change-password");
      } else {
        router.push("/dashboard");
      }
    } catch (err: any) {
      const status = err?.response?.status;
      setError(
        status === 401
          ? "That email and password don't match. Check them and try again."
          : status
            ? "Something went wrong on the server. Try again in a moment."
            : "Can't reach QuizBuilder. Check that the server is running."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-[1.1fr_1fr]">
      {/* Brand stage */}
      <aside className="stage hidden lg:flex flex-col justify-between p-12" aria-hidden>
        <div className="stage-glow w-[520px] h-[520px] -top-40 -right-40 bg-amber-500/30" />
        <div className="stage-glow w-[420px] h-[420px] bottom-0 -left-32 bg-violet-500/25" style={{ animationDelay: "-6s" }} />
        <div className="flex items-center gap-3">
          <Image src="/icon-64.png" alt="" width={40} height={40} className="rounded-xl shadow-glow" />
          <Wordmark dark className="text-2xl" />
        </div>

        {/* Floating sample cards */}
        <div className="relative h-[340px] my-8">
          <FloatCard className="left-[4%] top-[6%]" r="-6deg" delay="0s">
            <p className="text-[11px] uppercase tracking-wider text-amber-300/90 font-semibold mb-2">Question 3 of 10</p>
            <p className="font-display text-lg font-semibold mb-3">Which gas do plants take in?</p>
            {["Oxygen", "Carbon dioxide", "Nitrogen"].map((o, i) => (
              <div key={o} className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 mb-1.5 text-sm ${i === 1 ? "bg-amber-400 text-ink font-semibold" : "bg-white/[0.06] text-white/80"}`}>
                <span className={`grid place-items-center w-5 h-5 rounded-md text-[11px] font-bold ${i === 1 ? "bg-ink/15" : "bg-white/10"}`}>{"ABC"[i]}</span>{o}
              </div>
            ))}
          </FloatCard>
          <FloatCard className="right-[6%] top-0 w-52" r="5deg" delay="-2.5s">
            <p className="text-[11px] uppercase tracking-wider text-violet-300 font-semibold mb-1">Live game · PIN</p>
            <p className="font-display text-4xl font-extrabold tracking-[0.12em]">482 913</p>
            <div className="flex -space-x-2 mt-3">
              {["#f59400", "#0ea5a4", "#7c5cff", "#f25f5c", "#10b981"].map((c, i) => (
                <span key={c} className="w-7 h-7 rounded-full ring-2 ring-ink grid place-items-center text-[11px] font-bold" style={{ background: c }}>{"ABMJS"[i]}</span>
              ))}
              <span className="w-7 h-7 rounded-full ring-2 ring-ink bg-white/10 grid place-items-center text-[10px]">+19</span>
            </div>
          </FloatCard>
          <FloatCard className="right-[14%] bottom-0 w-56" r="-3deg" delay="-4.5s">
            <div className="flex items-center gap-3">
              <div className="relative w-14 h-14">
                <svg viewBox="0 0 36 36" className="w-14 h-14 -rotate-90"><circle cx="18" cy="18" r="15" fill="none" stroke="rgb(255 255 255 / .1)" strokeWidth="4" /><circle cx="18" cy="18" r="15" fill="none" stroke="#34d399" strokeWidth="4" strokeDasharray="94.2" strokeDashoffset="14" strokeLinecap="round" /></svg>
                <span className="absolute inset-0 grid place-items-center font-display font-bold text-sm">86%</span>
              </div>
              <div><p className="font-semibold text-sm">Chloe handed in</p><p className="text-xs text-white/60">Photosynthesis · just now</p></div>
            </div>
          </FloatCard>
        </div>

        <div>
          <p className="font-display text-4xl font-bold leading-[1.1] tracking-tight max-w-md">
            Write it once.<br /><span className="text-honey">Share it, play it live,</span><br />or practise anywhere.
          </p>
          <p className="text-white/60 mt-4 max-w-sm text-sm">Tests, live classroom games and an offline practice app — on your own server.</p>
        </div>
      </aside>

      {/* Form */}
      <main className="flex items-center justify-center p-6" style={{ backgroundImage: "var(--hex)" }}>
      <div className="w-full max-w-sm rise">
        <div className="mb-8">
          <div className="flex items-center gap-3 mb-6 lg:hidden">
            <Image src="/icon-64.png" alt="QuizBuilder" width={36} height={36} className="rounded-lg" />
            <Wordmark className="text-2xl" />
          </div>
          <h1 className="font-display text-3xl font-bold text-gray-900">Welcome back</h1>
          <p className="text-sm text-gray-500 mt-1">Sign in to your QuizBuilder.</p>
        </div>
        <form onSubmit={handleSubmit} className="bg-white rounded-3xl shadow-lift border border-gray-200/80 p-8 space-y-5">
          {error && (
            <p role="alert" className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
          <div>
            <label className="label">Email</label>
            <input
              type="email"
              required
              autoFocus
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input w-full"
            />
          </div>
          <div>
            <label className="label">Password</label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="input w-full"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="btn-primary w-full justify-center !py-3 !text-base"
          >
            {loading ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <p className="text-xs text-gray-400 text-center mt-6">Students don&apos;t need an account — they join with a code.</p>
      </div>
      </main>
    </div>
  );
}

function FloatCard({ className, r, delay, children }: { className: string; r: string; delay: string; children: React.ReactNode }) {
  return (
    <div className={`absolute animate-float rounded-2xl border border-white/10 bg-white/[0.07] backdrop-blur-md p-4 shadow-2xl ${className}`}
      style={{ ["--r" as any]: r, animationDelay: delay }}>
      {children}
    </div>
  );
}
