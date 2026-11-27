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

const AXIS = "#7d8ba0";
const GRID = "rgba(23,35,52,0.08)";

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
              background: "#ffffff",
              border: "1px solid #d7e0ea",
              borderRadius: 8,
              fontSize: 12,
              color: "#172334",
            }}
            labelStyle={{ color: "#43536a" }}
          />
          <Legend wrapperStyle={{ fontSize: 10, color: AXIS, letterSpacing: "0.04em" }} />
          <Line
            type="monotone"
            dataKey="predicted"
            name="Mean predicted"
            stroke="#0d9488"
            strokeWidth={2}
            dot={{ r: 3 }}
          />
          <Line
            type="monotone"
            dataKey="observed"
            name="Observed hit rate"
            stroke="#2563eb"
            strokeWidth={2}
            dot={{ r: 3 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
