"use client";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export interface ProbePoint { at: string; latencyMs: number; status: number | null; healthy: boolean; error: string | null }

const LINE = "#257de0";
const FAIL = "#dc3c3d";
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** Probe latency over time; failed probes are marked, and the alert threshold is a dashed reference line. */
export function LatencyChart({ points, thresholdMs }: { points: ProbePoint[]; thresholdMs: number }) {
  const max = Math.max(thresholdMs * 1.25, ...points.map((p) => p.latencyMs));
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 12, right: 24, bottom: 0, left: -8 }}>
          <CartesianGrid vertical={false} stroke="#efeeec" />
          <XAxis dataKey="at" tickFormatter={time} stroke="#9a9ca3" fontSize={11} tickLine={false} axisLine={false} minTickGap={40} />
          <YAxis domain={[0, Math.ceil(max / 100) * 100]} stroke="#9a9ca3" fontSize={11} tickLine={false} axisLine={false} width={44} />
          <ReferenceLine y={thresholdMs} stroke="#62646b" strokeDasharray="4 4" label={{ value: `threshold ${thresholdMs} ms`, position: "insideTopRight", fill: "#62646b", fontSize: 11 }} />
          <Tooltip
            cursor={{ stroke: "#d3d2cf" }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0]!.payload as ProbePoint;
              return (
                <div className="rounded-md border border-line bg-white px-3 py-2 text-[12px] shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
                  <p className="font-medium text-ink">{new Date(p.at).toLocaleTimeString()}</p>
                  <p className="mt-1 flex justify-between gap-6 text-ink-2">Latency <span className="font-medium text-ink tabular-nums">{p.latencyMs} ms</span></p>
                  <p className="flex justify-between gap-6 text-ink-2">Response <span className={`font-medium tabular-nums ${p.healthy ? "text-good" : "text-bad"}`}>{p.status ?? p.error ?? "—"}</span></p>
                </div>
              );
            }}
          />
          <Line type="monotone" dataKey="latencyMs" stroke={LINE} strokeWidth={2} isAnimationActive={false}
            dot={(props: { cx?: number; cy?: number; index?: number; payload?: ProbePoint }) =>
              props.payload && !props.payload.healthy
                ? <circle key={props.index} cx={props.cx} cy={props.cy} r={4.5} fill={props.payload.status !== null && props.payload.status < 300 ? "#fbb315" : FAIL} stroke="#fff" strokeWidth={2} />
                : <g key={props.index} />}
            activeDot={{ r: 5, stroke: "#fff", strokeWidth: 2, fill: LINE }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
