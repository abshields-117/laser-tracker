"use client";

/**
 * OverdueTreatmentTab
 *
 * Shows patients on active treatment plans whose last laser session was
 * more than OVERDUE_DAYS ago (default 56 days / 8 weeks).
 *
 * Query strategy:
 *  1. Fetch all active treatment_plans (status = 'active').
 *  2. For each plan, fetch the most-recent treatment row.
 *  3. Flag plans where:
 *       - Most-recent treatment_date > OVERDUE_DAYS ago, OR
 *       - No treatments exist AND plan created_at > OVERDUE_DAYS ago.
 *  4. Sort by most-overdue first (descending days).
 */

import React, { useState, useEffect, useCallback } from "react";
import { supabase } from "@/lib/supabaseClient";
import {
  AlertTriangle,
  Loader2,
  CheckCircle,
  Calendar,
  RefreshCw,
  ExternalLink,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { Patient, TreatmentPlan, Treatment } from "@/lib/types";

const OVERDUE_DAYS = 56; // 8 weeks — typical inter-session gap for laser hair removal

interface OverdueEntry {
  plan: TreatmentPlan;
  patient: Patient;
  lastTreatment: Treatment | null;
  daysSince: number; // days since last treatment (or days since plan created if no treatments)
}

function urgencyColor(days: number): {
  bg: string;
  text: string;
  badge: string;
  badgeText: string;
} {
  if (days >= 91)
    return {
      bg: "bg-red-50 border-red-200",
      text: "text-red-800",
      badge: "bg-red-100 text-red-700",
      badgeText: `${days}d overdue`,
    };
  if (days >= 71)
    return {
      bg: "bg-orange-50 border-orange-200",
      text: "text-orange-800",
      badge: "bg-orange-100 text-orange-700",
      badgeText: `${days}d overdue`,
    };
  return {
    bg: "bg-yellow-50 border-yellow-200",
    text: "text-yellow-800",
    badge: "bg-yellow-100 text-yellow-700",
    badgeText: `${days}d overdue`,
  };
}

export default function OverdueTreatmentTab() {
  const router = useRouter();
  const [entries, setEntries] = useState<OverdueEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverdue = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - OVERDUE_DAYS);
      const cutoffIso = cutoffDate.toISOString();

      // 1. All active plans
      const { data: plans, error: plansErr } = await supabase
        .from("treatment_plans")
        .select("*")
        .eq("status", "active");

      if (plansErr) throw plansErr;
      if (!plans || plans.length === 0) {
        setEntries([]);
        return;
      }

      // 2. Collect unique patient IDs for a bulk patient fetch
      const patientIds = [...new Set(plans.map((p) => p.patient_id))];

      const { data: patients, error: patientsErr } = await supabase
        .from("patients")
        .select("*")
        .in("id", patientIds);

      if (patientsErr) throw patientsErr;

      const patientMap = new Map<string, Patient>(
        (patients || []).map((p) => [p.id, p])
      );

      // 3. For each plan, fetch latest treatment (single-row limit)
      const now = new Date();
      const results: OverdueEntry[] = [];

      await Promise.all(
        plans.map(async (plan) => {
          const { data: txRows } = await supabase
            .from("treatments")
            .select("*")
            .eq("plan_id", plan.id)
            .order("treatment_date", { ascending: false })
            .limit(1);

          const lastTreatment: Treatment | null = txRows?.[0] || null;
          const patient = patientMap.get(plan.patient_id);
          if (!patient) return; // skip if patient not found (shouldn't happen)

          let referenceDate: Date;
          if (lastTreatment) {
            referenceDate = new Date(lastTreatment.treatment_date);
          } else {
            // No treatments at all — use plan creation date
            referenceDate = new Date(plan.created_at || now.toISOString());
          }

          const daysSince = Math.floor(
            (now.getTime() - referenceDate.getTime()) / (1000 * 60 * 60 * 24)
          );

          if (daysSince >= OVERDUE_DAYS) {
            results.push({ plan, patient, lastTreatment, daysSince });
          }
        })
      );

      // Sort most-overdue first
      results.sort((a, b) => b.daysSince - a.daysSince);
      setEntries(results);
    } catch (err) {
      console.error("OverdueTreatmentTab error:", err);
      setError("Failed to load overdue patients. Check console for details.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverdue();
  }, [loadOverdue]);

  if (loading) {
    return (
      <div className="p-12 flex justify-center">
        <Loader2 className="w-8 h-8 text-amber-500 animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8 text-center text-red-600">
        <AlertTriangle className="w-10 h-10 mx-auto mb-2 text-red-400" />
        <p className="font-semibold">{error}</p>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
      {/* Header */}
      <div className="bg-amber-50 border-b border-amber-200 p-4 flex items-center justify-between">
        <div>
          <h2 className="font-semibold text-amber-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-500" />
            Overdue for Treatment ({entries.length})
          </h2>
          <p className="text-xs text-amber-700 mt-1">
            Active plans with no session in the last {OVERDUE_DAYS} days (
            {OVERDUE_DAYS / 7} weeks). Follow up with these patients.
          </p>
        </div>
        <button
          onClick={loadOverdue}
          className="px-3 py-2 bg-amber-100 hover:bg-amber-200 text-amber-800 text-sm font-semibold rounded-lg flex items-center gap-2 border border-amber-300"
        >
          <RefreshCw className="w-4 h-4" />
          Refresh
        </button>
      </div>

      {/* Empty state */}
      {entries.length === 0 && (
        <div className="p-12 text-center text-slate-500">
          <CheckCircle className="w-12 h-12 text-green-400 mx-auto mb-3" />
          <p className="text-lg font-medium">All patients are on schedule!</p>
          <p className="text-sm">
            No active plans with a session gap over {OVERDUE_DAYS} days.
          </p>
        </div>
      )}

      {/* Entries */}
      {entries.length > 0 && (
        <div className="divide-y divide-slate-100">
          {entries.map(({ plan, patient, lastTreatment, daysSince }) => {
            const { bg, badge, badgeText } = urgencyColor(daysSince);
            const lastDateDisplay = lastTreatment
              ? new Date(lastTreatment.treatment_date).toLocaleDateString()
              : "No sessions yet";

            const sessionsLabel =
              plan.sessions_completed != null && plan.total_sessions != null
                ? `${plan.sessions_completed} / ${plan.total_sessions} sessions`
                : plan.sessions_completed != null
                ? `${plan.sessions_completed} sessions completed`
                : "No session count";

            return (
              <div
                key={plan.id}
                className={`p-5 ${bg} border-l-4 hover:brightness-95 transition-all`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  {/* Patient info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <div className="w-9 h-9 bg-white/70 text-slate-700 rounded-full flex items-center justify-center font-bold text-sm border border-slate-200 flex-shrink-0">
                        {patient.first_name?.[0]}
                        {patient.last_name?.[0]}
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">
                          {patient.first_name} {patient.last_name}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          {patient.phone || patient.email || "No contact info"}
                        </p>
                      </div>
                    </div>

                    {/* Plan details */}
                    <div className="flex flex-wrap gap-2 mt-2">
                      {plan.package_name && (
                        <span className="bg-white/60 border border-slate-200 text-slate-700 text-xs font-semibold px-2 py-0.5 rounded-full">
                          {plan.package_name}
                        </span>
                      )}
                      <span className="bg-white/60 border border-slate-200 text-slate-600 text-xs px-2 py-0.5 rounded-full">
                        {sessionsLabel}
                      </span>
                      <span
                        className={`text-xs font-bold px-2 py-0.5 rounded-full ${badge}`}
                      >
                        {badgeText}
                      </span>
                    </div>

                    {/* Last session date */}
                    <div className="flex items-center gap-1 mt-2 text-xs text-slate-600">
                      <Calendar className="w-3 h-3 flex-shrink-0" />
                      <span>
                        Last session:{" "}
                        <strong>{lastDateDisplay}</strong>
                        {lastTreatment?.session_number != null && (
                          <> (Session #{lastTreatment.session_number})</>
                        )}
                      </span>
                    </div>
                  </div>

                  {/* Action */}
                  <div className="flex-shrink-0 self-start">
                    <button
                      onClick={() => router.push(`/patients/${patient.id}`)}
                      className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold rounded-lg border border-slate-300 shadow-sm flex items-center gap-2 whitespace-nowrap"
                    >
                      <ExternalLink className="w-4 h-4" />
                      View Chart
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
