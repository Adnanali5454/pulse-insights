"use client"

import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts"

import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"

const config: ChartConfig = {
  visitors: { label: "Visitors", color: "#0C2340" },
  sessions: { label: "Visits", color: "#6b7a90" },
  leads: { label: "Leads", color: "#C9A227" },
}

/** Visitors, visits and leads by day. */
export function DaysChart({ data }: { data: { day: string; visitors: number; sessions: number; leads: number }[] }) {
  return (
    <ChartContainer config={config} className="h-64 w-full">
      <AreaChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="day" tickLine={false} axisLine={false} minTickGap={32} tickFormatter={(d: string) => d.slice(5)} />
        <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={32} />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Area dataKey="sessions" type="monotone" stroke="var(--color-sessions)" fill="var(--color-sessions)" fillOpacity={0.12} />
        <Area dataKey="visitors" type="monotone" stroke="var(--color-visitors)" fill="var(--color-visitors)" fillOpacity={0.2} />
        <Area dataKey="leads" type="monotone" stroke="var(--color-leads)" fill="var(--color-leads)" fillOpacity={0.35} />
      </AreaChart>
    </ChartContainer>
  )
}
