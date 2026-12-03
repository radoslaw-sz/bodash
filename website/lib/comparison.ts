/** Mirrors the table in the README. Neutral, typical usage; verify before changing. */
export const comparisonColumns = ["BoDash", "Backstage", "Port / Cortex / OpsLevel", "Grafana"] as const

export const comparisonRows: { label: string; cells: [string, string, string, string] }[] = [
  { label: "Hosting", cells: ["Self-hosted (Docker + Postgres)", "Self-hosted", "SaaS (some self-hosted options)", "Self-hosted or Grafana Cloud"] },
  { label: "Who configures it", cells: ["Your coding agent, in conversation", "A platform team: YAML catalog, plugins, React", "Admins in a UI: blueprints, scorecards", "Dashboard authors: queries and panels"] },
  { label: "Setup", cells: ["npx @bodash-app/cli init, one container", "Scaffold an app, wire plugins, build and deploy", "Sign up, install integrations", "Install, add data sources"] },
  { label: "A new view", cells: ["One sentence to the agent", "Write or install a plugin", "Configure a blueprint or widget", "Build a panel and query"] },
  { label: "Data", cells: ["Live provider APIs, read-only", "Software catalog + plugins", "Synced catalog entities", "Metrics, logs, SQL data sources"] },
  { label: "When nothing fits", cells: ["Agent writes a sandboxed block; good ones get promoted", "Write a plugin", "Limited to what the product offers", "Panel plugins"] },
  { label: "Agents and MCP", cells: ["Core idea: the agent is the interface", "Via plugins", "Varies by product", "Varies"] },
  { label: "Licence", cells: ["Apache 2.0", "Apache 2.0", "Proprietary", "AGPL-3.0 (OSS edition)"] },
]
