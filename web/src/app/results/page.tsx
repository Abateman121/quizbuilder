"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { SkeletonRow } from "@/components/ui";
import { plural, timeAgo } from "@/lib/questionTypes";

/*
 * Results: every test with its activity. One test's results live in that
 * test's Results tab (/tests/{id}?tab=results); old /results?test_id=… links
 * are forwarded there.
 */

type Overview = {
  test_id: string; title: string; published: boolean; submitted: number; in_progress: number;
  awaiting_review: number; avg_score_pct: number | null; pass_rate_pct: number | null; last_submitted_at: string | null;
};
function ResultsInner() {
  const params = useSearchParams();
  const router = useRouter();
  const testId = params.get("test_id");
  const gradeFirst = params.get("grade") === "1";
  const [overview, setOverview] = useState<Overview[] | null>(null);
  const [err, setErr] = useState("");

  // One test's results now live in that test's Results tab
  useEffect(() => {
    if (testId) router.replace(`/tests/${testId}?tab=results${gradeFirst ? "&grade=1" : ""}`);
  }, [testId, gradeFirst, router]);

  useEffect(() => {
    api.get("/results/overview").then((r) => setOverview(r.data)).catch(() => setErr("Could not load results. Check your connection and reload."));
  }, []);

  if (testId) return null;
  const withActivity = (overview ?? []).filter((o) => o.submitted || o.in_progress);
  const sorted = gradeFirst ? [...withActivity].sort((a, b) => b.awaiting_review - a.awaiting_review) : withActivity;

  return (
    <div className="max-w-5xl">
      <div className="mb-5">
        <h1 className="text-2xl font-bold text-gray-900">Results</h1>
        <p className="text-sm text-gray-500">Every test students have taken on their own. Click one to see its students and grade answers.</p>
      </div>

      {err && <div className="card text-gray-700">{err}</div>}

      {!overview ? (
        <div className="space-y-2">{[1, 2, 3].map((i) => <SkeletonRow key={i} />)}</div>
      ) : !withActivity.length ? (
        <div className="text-center py-16 border-2 border-dashed border-gray-200 rounded-2xl bg-white">
          <p className="text-gray-800 font-semibold mb-1">No results yet</p>
          <p className="text-sm text-gray-500 mb-4">When students hand in a test, their scores show up here.</p>
          <Link href="/tests" className="btn-primary">Go to your tests</Link>
        </div>
      ) : (
        <div className="card p-0 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500 text-left">
              <tr>
                <th className="px-4 py-2 font-medium">Test</th>
                <th className="px-4 py-2 font-medium text-right">Handed in</th>
                <th className="px-4 py-2 font-medium text-right">Average</th>
                <th className="px-4 py-2 font-medium text-right">Passed</th>
                <th className="px-4 py-2 font-medium text-right">To grade</th>
                <th className="px-4 py-2 font-medium text-right">Latest</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((o) => (
                <tr key={o.test_id} onClick={() => router.push(`/tests/${o.test_id}?tab=results${o.awaiting_review ? "&grade=1" : ""}`)} className="border-t border-gray-100 hover:bg-amber-50/40 cursor-pointer">
                  <td className="px-4 py-3 font-medium text-gray-900">
                    {o.title}
                    {o.in_progress > 0 && <span className="ml-2 text-[11px] text-blue-600">● {o.in_progress} taking it now</span>}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{o.submitted}</td>
                  <td className="px-4 py-3 text-right tabular-nums font-semibold">{o.avg_score_pct !== null ? `${o.avg_score_pct}%` : "—"}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{o.pass_rate_pct !== null ? `${o.pass_rate_pct}%` : "—"}</td>
                  <td className="px-4 py-3 text-right">{o.awaiting_review ? <span className="text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">✎ {o.awaiting_review}</span> : <span className="text-gray-300">—</span>}</td>
                  <td className="px-4 py-3 text-right text-xs text-gray-500">{timeAgo(o.last_submitted_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {(overview.length - withActivity.length) > 0 && (
            <p className="px-4 py-2 text-xs text-gray-400 border-t border-gray-100">{plural(overview.length - withActivity.length, "test")} with no attempts yet {overview.length - withActivity.length === 1 ? "is" : "are"} not listed.</p>
          )}
        </div>
      )}

    </div>
  );
}

export default function ResultsPage() {
  return <Suspense><ResultsInner /></Suspense>;
}
