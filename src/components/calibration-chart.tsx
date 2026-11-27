"use client";

import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { CalibrationBin } from "@/lib/engine/calibration";

const AXIS = "#94a3b8";
const GRID = "rgba(148,163,184,0.14)";

export function CalibrationChart({ bins }: { bins: CalibrationBin[] }) {
  const data = bins.map((bin) => ({
    label: `${Math.round(bin.lower * 100)}–${Math.round(bin.upper * 100)}%`,
    predicted: Number((bin.meanPredicted * 100).toFixed(1)),
    observed: Number((bin.observedRate * 100).toFixed(1)),
    count: bin.count,
  }));

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: -16 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="label" stroke={AXIS} fontSize={10} tickLine={false} axisLine={false} />
          <YAxis
            domain={[0, 100]}
            stroke={AXIS}
            fontSize={10}
            tickLine={false}
            axisLine={false}
            unit="%"
          />
          <Tooltip
            contentStyle={{
              background: "#111c2d",
              border: "1px solid #29384d",
              borderRadius: 8,
              fontSize: 12,
              color: "#f1f5f9",
            }}
            labelStyle={{ color: "#94a3b8" }}
          />
          <Legend wrapperStyle={{ fontSize: 10, color: AXIS, letterSpacing: "0.04em" }} />
          <Line
            type="monotone"
            dataKey="predicted"
            name="Mean predicted"
            stroke="#00d6b5"
            strokeWidth={2}
            dot={{ r: 3 }}
          />
          <Line
            type="monotone"
            dataKey="observed"
            name="Observed hit rate"
            stroke="#00c8ff"
            strokeWidth={2}
            dot={{ r: 3 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
